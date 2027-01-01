// SPDX-License-Identifier: MPL-2.0

/**
 * A SINCRONIA POR UMA MÍDIA NA TELA (M1, `docs/ARQUITETURA.md` §7.6.1). Quem está na conta leva, traz e aprova; quem não está pede para
 * entrar ou digita as 12 palavras. No Ekfrase Desktop e no Writer OS as mídias aparecem numa lista; no site, a pessoa abre e baixa arquivos.
 * O que acontece por trás está em `troca-por-midia.ts`. Quem abre: `abrir-por-midia.tsx`.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { abrirPorMidia } from './abrir-por-midia.tsx';
import * as chaves from './chaves.ts';
import { Andamento, BarraDaSenha, chaveDoErro, textoDoErro } from './Conta.tsx';
import { noApp } from './enderecos.ts';
import { Janela } from './Janela.tsx';
import { ouvirDesde } from './ouvir-desde.ts';
import { aprovarEntrada, pedidoEsperando, pedirEntrada, type ArquivoPronto, type OpcoesDeAprovar, type PassoDaAprovacao, type PedidoFeito } from './por-midia.ts';
import type { Resposta } from './ponte.ts';
import { tentar } from './tentar.ts';
import type { T } from './tipos.ts';
import type { LinhaDoApp } from './troca-de-todos.ts';
import {
  aoMudarTroca,
  aoTrazerOsQueEsperam,
  appsOferecidos,
  aprovarNaMidia,
  desistirDoPedido,
  entrarComPalavras,
  entrarComResposta,
  estadoDaTroca,
  gravarPedidoNaMidia,
  largarMidia,
  levarApp,
  levarParaMidia,
  pararTrocaDeTodos,
  ponteDaMidia,
  ponteDeTodos,
  reconhecer,
  trazerDeMidia,
  trazerPacote,
  usarMidia,
  type EstadoDaTroca,
  type MidiaNaTela,
  type PedidoNaMidia,
  type Trouxe,
} from './troca-por-midia.ts';
import { comOutraConta, oApp, textoDaFase, textoDoAlto, textoDoApp } from './troca-textos.ts';

export interface PropsDaMidia {
  readonly t: T;
  readonly idioma?: string;
  readonly aoEntrar?: () => void;
}

// ---------- os textos ----------

/** Os erros que só existem aqui; os outros são os da conta. */
const ERROS = new Set([
  'formato', 'mexido', 'nao-e-ekfr', 'nao-e-pacote', 'outro-tipo', 'versao-nova', 'deste_aparelho', 'este_saiu', 'revogado', 'sem_pedido', 'outro_pedido',
  'sem_armazenamento', 'ja_na_conta', 'codigo_errado', 'sem_aparelho', 'midia_falhou', 'midia_sem_espaco',
]);
const nomeDoApp = (t: T, app: unknown): string => t(`nucleo.app.${String(app)}`);

function textoDoErroDaMidia(t: T, r: { readonly erro: string; readonly [k: string]: unknown }): string {
  if (r.erro === 'outro_app') return t('nucleo.midia.erro.outro_app', { app: nomeDoApp(t, r['app']) });
  if (ERROS.has(r.erro)) return t(`nucleo.midia.erro.${r.erro}`);
  return chaveDoErro(r.erro) === 'nucleo.erro.servidor' && r.erro !== 'servidor' ? t('nucleo.midia.erro.formato') : textoDoErro(t, r.erro, r);
}

function textoDoQueVeio(t: T, r: Trouxe): string {
  const de = { app: nomeDoApp(t, r.app), nome: r.de.nome || t('nucleo.chaves.aparelhos.sem_nome') };
  const partes = [t(r.aceitos > 0 ? 'nucleo.midia.trouxe' : 'nucleo.midia.trouxe.nada', de)];
  if (r.paraOutros) partes.push(t('nucleo.midia.trouxe.para_outros'));
  if (r.recusados > 0 || r.semLugar.length > 0) partes.push(t('nucleo.midia.trouxe.recusados'));
  return partes.join(' ');
}

interface Recado {
  readonly ok: boolean;
  readonly texto: string;
}

const Recados = ({ lista }: { lista: readonly Recado[] }) => (
  <>
    {lista.map((r, i) => (
      <p key={i} class={r.ok ? 'ekf-ok' : 'ekf-erro'} role={r.ok ? 'status' : 'alert'}>
        {r.texto}
      </p>
    ))}
  </>
);

// ---------- os arquivos do site ----------

function baixar(a: ArquivoPronto): void {
  const url = URL.createObjectURL(new Blob([a.bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = a.nome;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function EscolherArquivos({ rotulo, principal, ocupado, aoEscolher }: { rotulo: string; principal?: boolean; ocupado?: boolean; aoEscolher: (arquivos: Uint8Array[]) => void }) {
  const campo = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" class={principal ? 'ekf-botao principal' : 'ekf-botao'} disabled={ocupado} aria-busy={ocupado} onClick={() => campo.current?.click()}>
        {rotulo}
      </button>
      <input
        ref={campo}
        type="file"
        accept=".ekfr"
        multiple
        hidden
        aria-label={rotulo}
        onChange={async (e) => {
          const c = e.currentTarget;
          const lidos = await Promise.all([...(c.files ?? [])].map(async (f) => new Uint8Array(await f.arrayBuffer())));
          c.value = '';
          if (lidos.length > 0) aoEscolher(lidos);
        }}
      />
    </>
  );
}

const Parte = ({ titulo, teste, children }: { titulo: string; teste: string; children: ComponentChildren }) => (
  <div class="ekf-secao" data-midia-parte={teste}>
    <h3>{titulo}</h3>
    {children}
  </div>
);

function useTroca(): EstadoDaTroca {
  const [, setV] = useState(0);
  const e = estadoDaTroca();
  useEffect(() => ouvirDesde(e, estadoDaTroca, aoMudarTroca, () => setV((n) => n + 1)), []);
  return e;
}

// ---------- entrar na conta ----------

function Entrar({ t, aoEntrar }: { t: T; aoEntrar: (recado: string) => void }) {
  const { midias } = useTroca();
  const noComputador = ponteDaMidia() !== null;
  const [pedido, setPedido] = useState<PedidoFeito | null>(pedidoEsperando);
  const [progresso, setProgresso] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [recados, setRecados] = useState<readonly Recado[]>([]);
  const [palavras, setPalavras] = useState('');
  const [arquivos, setArquivos] = useState<Uint8Array[]>([]);

  const fazer = async (f: () => Promise<void>) => {
    setOcupado(true);
    setRecados([]);
    try {
      const r = await tentar(f);
      if (r) erro(r);
    } finally {
      setOcupado(false);
      setProgresso(null);
    }
  };
  const erro = (r: { readonly erro: string }) => setRecados([{ ok: false, texto: textoDoErroDaMidia(t, r) }]);

  const pedir = () =>
    fazer(async () => {
      const r = await pedirEntrada({ aoProgredir: setProgresso });
      if (r.ok) setPedido(r.pedido);
      else erro(r);
    });
  const abrirResposta = (lidos: Uint8Array[]) =>
    fazer(async () => {
      const abertos = lidos.map(reconhecer);
      const resposta = abertos.find((a) => a.tipo === 'resposta');
      if (!resposta) return setRecados([{ ok: false, texto: t('nucleo.midia.entrar.sem_resposta') }]);
      const r = await entrarComResposta(resposta.resposta, abertos.flatMap((a) => (a.tipo === 'pacote' ? [a.bytes] : [])));
      if (r.ok) aoEntrar(t('nucleo.midia.entrou'));
      else erro(r);
    });
  const comPalavras = () =>
    fazer(async () => {
      if (!palavras.trim()) return setRecados([{ ok: false, texto: textoDoErro(t, 'kit_quantidade') }]);
      const r = await entrarComPalavras(palavras, arquivos);
      if (!r.ok) return erro(r);
      setPalavras('');
      aoEntrar(t(r.conferido ? 'nucleo.midia.entrou' : 'nucleo.midia.entrou.sem_conferir'));
    });

  return (
    <>
      <p class="ekf-dica">{t('nucleo.midia.entrar.texto')}</p>
      <Recados lista={recados} />
      {pedido ? (
        <Parte titulo={t('nucleo.midia.pedido.titulo')} teste="pedido">
          <p>{t('nucleo.midia.pedido.codigo')}</p>
          <p class="ekf-codigo" data-teste="midia-codigo">
            {pedido.codigo}
          </p>
          <ol class="ekf-passos">
            <li>{t(noComputador ? 'nucleo.midia.pedido.passo1.computador' : 'nucleo.midia.pedido.passo1')}</li>
            <li>{t('nucleo.midia.pedido.passo2')}</li>
            <li>{t(noComputador ? 'nucleo.midia.pedido.passo3.computador' : 'nucleo.midia.pedido.passo3')}</li>
          </ol>
          <div class="ekf-linha">
            {noComputador ? (
              midias.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  class="ekf-botao principal"
                  disabled={ocupado}
                  onClick={() =>
                    void fazer(async () => {
                      const r = await gravarPedidoNaMidia(m.id);
                      if (r.ok) setRecados([{ ok: true, texto: t('nucleo.midia.pedido.gravado', { midia: m.nome }) }]);
                      else erro(r);
                    })
                  }
                >
                  {t('nucleo.midia.pedido.gravar_em', { midia: m.nome })}
                </button>
              ))
            ) : (
              <>
                <button type="button" class="ekf-botao principal" onClick={() => baixar(pedido.arquivo)}>
                  {t('nucleo.midia.pedido.baixar')}
                </button>
                <EscolherArquivos rotulo={t('nucleo.midia.pedido.abrir')} ocupado={ocupado} aoEscolher={(b) => void abrirResposta(b)} />
              </>
            )}
            <button type="button" class="ekf-botao" disabled={ocupado} onClick={() => (void desistirDoPedido(), setPedido(null), setRecados([]))}>
              {t('nucleo.midia.pedido.desistir')}
            </button>
          </div>
          {noComputador && midias.length === 0 && <p class="ekf-dica">{t('nucleo.midia.nenhuma')}</p>}
        </Parte>
      ) : (
        <Parte titulo={t('nucleo.midia.pedir.titulo')} teste="pedir">
          <p class="ekf-dica">{t('nucleo.midia.pedir.texto')}</p>
          <BarraDaSenha t={t} fracao={progresso} soAqui />
          <div class="ekf-linha">
            <button type="button" class="ekf-botao principal" disabled={ocupado} aria-busy={ocupado} onClick={() => void pedir()}>
              {t('nucleo.midia.pedir.botao')}
            </button>
          </div>
        </Parte>
      )}
      <Parte titulo={t('nucleo.midia.palavras.titulo')} teste="palavras">
        <form
          class="ekf-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void comPalavras();
          }}
        >
          <label class="ekf-campo">
            <span>{t('nucleo.midia.palavras.campo')}</span>
            <textarea rows={3} autoComplete="off" autoCapitalize="none" spellcheck={false} value={palavras} onInput={(e) => setPalavras(e.currentTarget.value)} />
            <small>{t(noComputador ? 'nucleo.midia.palavras.dica.computador' : 'nucleo.midia.palavras.dica')}</small>
          </label>
          <div class="ekf-linha">
            <button type="submit" class="ekf-botao" disabled={ocupado} aria-busy={ocupado}>
              {t('nucleo.midia.palavras.botao')}
            </button>
            {!noComputador && (
              <EscolherArquivos
                rotulo={arquivos.length > 0 ? t('nucleo.midia.palavras.arquivos', { count: arquivos.length }) : t('nucleo.midia.palavras.arquivo')}
                ocupado={ocupado}
                aoEscolher={setArquivos}
              />
            )}
          </div>
        </form>
      </Parte>
    </>
  );
}

// ---------- aprovar um aparelho ----------

interface PropsDeAprovar {
  readonly t: T;
  readonly idioma: string;
  readonly nome: string;
  /** O nome da mídia onde a resposta será gravada (no site, nenhuma: ela se baixa). */
  readonly midia?: string;
  /** O que se faz com a resposta: gravar na mídia, ou deixar para baixar. `levou: false` = os textos ainda vão. */
  readonly aprovar: (codigo: string, senha: string, o: OpcoesDeAprovar) => Promise<Resposta<{ levou?: boolean }>>;
  readonly aoAcabar: (levou: boolean) => void;
  /** `registrado`: o servidor já pode conhecer o aparelho, e a pessoa precisa saber. */
  readonly aoDesistir: (registrado: boolean) => void;
}

/** O Cancelar vale em todo passo (M1c): nada do que se espera aqui, o servidor ou a mídia, pode prender a pessoa na tela. */
function Aprovar({ t, idioma, nome, midia = '', aprovar, aoAcabar, aoDesistir }: PropsDeAprovar) {
  const [codigo, setCodigo] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [progresso, setProgresso] = useState<number | null>(null);
  const [passo, setPasso] = useState<PassoDaAprovacao>('senha');
  const parar = useRef<AbortController | null>(null);
  return (
    <form
      class="ekf-form"
      noValidate
      data-midia-parte="aprovar"
      data-passo={ocupado ? passo : undefined}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!codigo.trim() || !senha) return setErro(textoDoErro(t, 'vazio'));
        setErro('');
        setOcupado(true);
        setPasso('senha');
        const { signal } = (parar.current = new AbortController());
        const r = await tentar(() => aprovar(codigo, senha, { idioma, aoProgredir: setProgresso, aoPasso: setPasso, sinal: signal }));
        parar.current = null;
        setOcupado(false);
        setProgresso(null);
        setSenha('');
        if (r.ok) aoAcabar(r.levou !== false);
        else if (r.erro === 'cancelado') aoDesistir(r['registrado'] === true);
        else setErro(textoDoErroDaMidia(t, r));
      }}
    >
      <p>
        <strong>{t('nucleo.midia.aprovar.titulo', { nome })}</strong>
      </p>
      <p class="ekf-dica">{t('nucleo.midia.aprovar.texto')}</p>
      <label class="ekf-campo">
        <span>{t('nucleo.midia.aprovar.codigo')}</span>
        <input name="codigo" autoComplete="off" autoCapitalize="characters" spellcheck={false} maxLength={20} value={codigo} onInput={(e) => setCodigo(e.currentTarget.value)} />
      </label>
      <label class="ekf-campo">
        <span>{t('nucleo.midia.aprovar.senha')}</span>
        <input name="senha" type="password" autoComplete="current-password" value={senha} onInput={(e) => setSenha(e.currentTarget.value)} />
      </label>
      {ocupado && passo !== 'senha' ? (
        <Andamento key={passo} texto={t(`nucleo.midia.aprovar.passo.${passo}`, { midia })} demora={t(`nucleo.midia.aprovar.demora.${passo}`, { midia })} />
      ) : (
        <BarraDaSenha t={t} fracao={progresso} soAqui />
      )}
      {erro && (
        <p class="ekf-erro" role="alert">
          {erro}
        </p>
      )}
      <div class="ekf-linha">
        <button type="submit" class="ekf-botao principal" disabled={ocupado} aria-busy={ocupado}>
          {t('nucleo.midia.aprovar.botao')}
        </button>
        <button type="button" class="ekf-botao" data-teste="aprovar-cancelar" onClick={() => (parar.current ? parar.current.abort() : aoDesistir(false))}>
          {t(ocupado && passo === 'textos' ? 'nucleo.fechar' : 'nucleo.cancelar')}
        </button>
      </div>
    </form>
  );
}

// ---------- na conta, no site ----------

function PeloSite({ t, idioma }: { t: T; idioma: string }) {
  useTroca(); // o app se oferece depois de abrir
  const apps = appsOferecidos();
  const [ocupado, setOcupado] = useState(false);
  const [recados, setRecados] = useState<readonly Recado[]>([]);
  const [pedido, setPedido] = useState<Extract<ReturnType<typeof reconhecer>, { tipo: 'pedido' }> | null>(null);
  const [aprovado, setAprovado] = useState<{ readonly arquivo: ArquivoPronto; readonly nome: string } | null>(null);

  const levar = async (app: string, tudo: boolean) => {
    setOcupado(true);
    setRecados([]);
    const r = await tentar(() => levarApp(app, tudo));
    setOcupado(false);
    if (r.ok) baixar(r.arquivo);
    setRecados([r.ok ? { ok: true, texto: t('nucleo.midia.levou', { arquivo: r.arquivo.nome }) } : { ok: false, texto: textoDoErroDaMidia(t, r) }]);
  };
  const trazer = async (lidos: Uint8Array[]) => {
    setOcupado(true);
    setAprovado(null);
    const novos: Recado[] = [];
    for (const b of lidos) {
      const a = reconhecer(b);
      if (a.tipo === 'pedido') setPedido(a);
      else if (a.tipo === 'pacote') {
        const r = await tentar(() => trazerPacote(a.bytes));
        novos.push(r.ok ? { ok: true, texto: textoDoQueVeio(t, r) } : { ok: false, texto: textoDoErroDaMidia(t, r) });
      } else novos.push({ ok: false, texto: textoDoErroDaMidia(t, { erro: a.tipo === 'resposta' ? 'ja_na_conta' : a.erro }) });
    }
    setOcupado(false);
    setRecados(novos);
  };
  const botoesDeLevar = (tudo: boolean) =>
    apps.map((app) => (
      <button key={app} type="button" class="ekf-botao principal" disabled={ocupado} aria-busy={ocupado} onClick={() => void levar(app, tudo)}>
        {t('nucleo.midia.levar.botao', { app: nomeDoApp(t, app) })}
      </button>
    ));

  return (
    <>
      <p class="ekf-dica">{t('nucleo.midia.texto')}</p>
      <Recados lista={recados} />
      {pedido && (
        <Aprovar
          t={t}
          idioma={idioma}
          nome={pedido.nome}
          aprovar={async (codigo, senha, o) => {
            const r = await aprovarEntrada(pedido.pedido, codigo, senha, o);
            if (r.ok) setAprovado({ arquivo: r.arquivo, nome: r.nome });
            return r;
          }}
          aoAcabar={() => setPedido(null)}
          aoDesistir={(registrado) => {
            if (registrado) setRecados([{ ok: true, texto: t('nucleo.midia.aprovar.parou', { nome: pedido.nome }) }]);
            setPedido(null);
          }}
        />
      )}
      {aprovado && (
        <Parte titulo={t('nucleo.midia.aprovado.titulo', { nome: aprovado.nome })} teste="aprovado">
          <p>{t('nucleo.midia.aprovado.texto')}</p>
          <div class="ekf-linha">
            <button type="button" class="ekf-botao principal" onClick={() => baixar(aprovado.arquivo)}>
              {t('nucleo.midia.aprovado.baixar')}
            </button>
            {botoesDeLevar(true)}
          </div>
        </Parte>
      )}
      <Parte titulo={t('nucleo.midia.levar.titulo')} teste="levar">
        <p class="ekf-dica">{t('nucleo.midia.levar.texto')}</p>
        {apps.length > 0 ? <div class="ekf-linha">{botoesDeLevar(false)}</div> : <p class="ekf-dica">{t('nucleo.midia.sem_app')}</p>}
      </Parte>
      <Parte titulo={t('nucleo.midia.trazer.titulo')} teste="trazer">
        <p class="ekf-dica">{t('nucleo.midia.trazer.texto')}</p>
        <div class="ekf-linha">
          <EscolherArquivos rotulo={t('nucleo.midia.trazer.botao')} ocupado={ocupado} aoEscolher={(b) => void trazer(b)} />
        </div>
      </Parte>
    </>
  );
}

// ---------- os apps, na janela do Ekfrase Desktop (M1d) ----------

const SEM_BOTAO = new Set<LinhaDoApp['situacao']>(['espera', 'trocando', 'pronto']);
/** O Writer fechado que ainda não foi: a senha da pasta, digitada ali, tenta de novo. */
const PEDE_SENHA = new Set<LinhaDoApp['situacao']>(['trancado', 'falhou', 'sem-resposta', 'sem-espaco', 'parou']);

/** Uma linha por app: o que foi, o que veio, o que falta e por quê. */
function AppsDaMidia({ t, m }: { t: T; m: MidiaNaTela }) {
  if (!m.apps) return null;
  return (
    <ul class="ekf-apps-da-midia">
      {m.apps.map((l) => (
        <li key={l.app} data-app={l.app} data-situacao={l.situacao}>
          <strong>{nomeDoApp(t, l.app)}</strong>
          <span>
            {textoDoApp(t, l)}
            {comOutraConta(l, m) && <small>{t('nucleo.midia.app.outra_conta')}</small>}
          </span>
          {m.fase !== 'saiu' && l.app !== 'castelo' && !SEM_BOTAO.has(l.situacao) && <Resolver t={t} m={m} l={l} />}
        </li>
      ))}
    </ul>
  );
}

/** Na entrada da Biblioteca não há onde entrar na conta: quem não entrou vai para a estante, que tem o botão da conta no topo. */
const ondeResolver = (l: LinhaDoApp): string | undefined => (l.app === 'biblioteca' ? noApp('biblioteca') : undefined);

/** O que a pessoa pode fazer pelo app que não foi. */
function Resolver({ t, m, l }: { t: T; m: MidiaNaTela; l: LinhaDoApp }) {
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const comSenha = l.app === 'writer' && !l.aberto && PEDE_SENHA.has(l.situacao);
  const abrir = (
    <button type="button" class="ekf-botao" data-teste={`abrir-${l.app}`} onClick={() => void ponteDeTodos()?.abrir(l.app, ondeResolver(l))}>
      {t('nucleo.midia.app.abrir', { app: oApp(t, l.app) })}
    </button>
  );
  if (!comSenha) return <div class="ekf-linha">{abrir}</div>;
  return (
    <form
      class="ekf-form"
      noValidate
      data-midia-parte="senha-do-writer"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!senha) return setErro(textoDoErro(t, 'vazio'));
        setErro('');
        setOcupado(true);
        const r = await tentar(async () => (await ponteDeTodos()?.trocarWriter(m.id, senha)) ?? { ok: false as const, erro: 'midia' });
        setOcupado(false);
        setSenha('');
        if (!r.ok) setErro(r.erro === 'inesperado' ? textoDoErro(t, r.erro) : t(`nucleo.midia.writer.erro.${r.erro}`));
      }}
    >
      <label class="ekf-campo">
        <span>{t('nucleo.midia.writer.senha')}</span>
        <input name="senha" type="password" autoComplete="off" value={senha} onInput={(e) => setSenha(e.currentTarget.value)} />
        <small>{t('nucleo.midia.writer.dica')}</small>
      </label>
      {erro && (
        <p class="ekf-erro" role="alert">
          {erro}
        </p>
      )}
      <div class="ekf-linha">
        <button type="submit" class="ekf-botao principal" disabled={ocupado} aria-busy={ocupado}>
          {t('nucleo.midia.writer.botao')}
        </button>
        {abrir}
      </div>
    </form>
  );
}

// ---------- na conta, no Desktop e no Writer OS ----------

function PeloComputador({ t, idioma }: { t: T; idioma: string }) {
  const { midias, pedidos } = useTroca();
  const [aprovando, setAprovando] = useState<PedidoNaMidia | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [recados, setRecados] = useState<readonly Recado[]>([]);
  const fazer = async (f: () => Promise<unknown>) => {
    setOcupado(true);
    setRecados([]);
    const r = await tentar(f);
    setOcupado(false);
    if (r === false || (r && typeof r === 'object' && 'erro' in r)) setRecados([{ ok: false, texto: t('nucleo.midia.erro.midia_falhou') }]);
  };
  return (
    <>
      <p class="ekf-dica">{textoDoAlto(t)}</p>
      <Recados lista={recados} />
      {pedidos.map((q) =>
        aprovando?.arquivo === q.arquivo && aprovando.midia === q.midia ? null : (
          <p key={`${q.midia} ${q.arquivo}`} class="ekf-aviso">
            {t('nucleo.midia.aprovar.titulo', { nome: q.nome })}{' '}
            <button type="button" class="ekf-botao" onClick={() => (setRecados([]), setAprovando(q))}>
              {t('nucleo.midia.aprovar.ver')}
            </button>
          </p>
        ),
      )}
      {aprovando && (
        <Aprovar
          key={aprovando.arquivo}
          t={t}
          idioma={idioma}
          nome={aprovando.nome}
          midia={midias.find((m) => m.id === aprovando.midia)?.nome ?? ''}
          aprovar={(codigo, senha, o) => aprovarNaMidia(aprovando, codigo, senha, o)}
          aoAcabar={(levou) => {
            setRecados([{ ok: true, texto: t(levou ? 'nucleo.midia.aprovado.computador' : 'nucleo.midia.aprovado.indo', { nome: aprovando.nome }) }]);
            setAprovando(null);
          }}
          aoDesistir={(registrado) => {
            if (registrado) setRecados([{ ok: true, texto: t('nucleo.midia.aprovar.parou', { nome: aprovando.nome }) }]);
            setAprovando(null);
          }}
        />
      )}
      {midias.length === 0 ? (
        <p class="ekf-dica">{t('nucleo.midia.nenhuma')}</p>
      ) : (
        <ul class="ekf-lista-chaves" aria-live="polite">
          {midias.map((m) => (
            <li key={m.id} class="ekf-aparelho" data-midia={m.nome} data-fase={m.fase} data-escolhida={m.escolhida ? 'sim' : 'nao'}>
              <span class="ekf-aparelho-nome">
                <strong>{m.nome}</strong>
              </span>
              <AppsDaMidia t={t} m={m} />
              <small data-teste="fase-da-midia">{textoDaFase(t, m)}</small>
              <span class="ekf-linha">
                {m.fase === 'saiu' ? (
                  <button type="button" class="ekf-botao" onClick={() => void pararTrocaDeTodos(m.id)}>
                    {t('nucleo.fechar')}
                  </button>
                ) : m.fase === 'trocando' && m.apps ? (
                  <button type="button" class="ekf-botao" data-teste="parar-troca" onClick={() => void pararTrocaDeTodos(m.id)}>
                    {t('nucleo.midia.parar')}
                  </button>
                ) : m.escolhida ? (
                  <>
                    <button type="button" class="ekf-botao" disabled={ocupado} onClick={() => void fazer(() => levarParaMidia(m.id))}>
                      {t('nucleo.midia.levar.curto')}
                    </button>
                    <button type="button" class="ekf-botao" disabled={ocupado} onClick={() => void fazer(() => trazerDeMidia(m.id))}>
                      {t('nucleo.midia.trazer.curto')}
                    </button>
                    <button type="button" class="ekf-botao" disabled={ocupado} onClick={() => confirm(t('nucleo.midia.largar.confirmar', { midia: m.nome })) && void fazer(() => largarMidia(m.id))}>
                      {t('nucleo.midia.largar')}
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" class="ekf-botao principal" disabled={ocupado} onClick={() => void fazer(() => usarMidia(m.id))}>
                      {t('nucleo.midia.usar')}
                    </button>
                    {m.arquivos.length > 0 && (
                      <button type="button" class="ekf-botao" disabled={ocupado} onClick={() => void fazer(() => trazerDeMidia(m.id))}>
                        {t('nucleo.midia.trazer.curto')}
                      </button>
                    )}
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ---------- a tela, a janela e o aviso ----------

export function PorMidia({ t, idioma = document.documentElement.lang || 'pt-BR', aoEntrar, semTitulo }: PropsDaMidia & { readonly semTitulo?: boolean }) {
  const [, setV] = useState(0);
  const [recado, setRecado] = useState('');
  const [trazidos, setTrazidos] = useState<readonly Recado[]>([]);
  const daqui = chaves.marcaDasChavesDaqui();
  useEffect(() => ouvirDesde(daqui, chaves.marcaDasChavesDaqui, chaves.aoMudarChaves, () => setV((n) => n + 1)), []);
  useEffect(() => aoTrazerOsQueEsperam((r) => setTrazidos((l) => [...l, r.ok ? { ok: true, texto: textoDoQueVeio(t, r) } : { ok: false, texto: textoDoErroDaMidia(t, r) }])), []);
  const naConta = chaves.aparelhoParaDocumentos() !== null;
  return (
    <div class="ekf-secao" data-ekf-secao="midia">
      {!semTitulo && <h3>{t('nucleo.midia.titulo')}</h3>}
      {recado && (
        <p class="ekf-ok" role="status">
          {recado}
        </p>
      )}
      <Recados lista={trazidos} />
      {!naConta ? (
        <Entrar
          t={t}
          aoEntrar={(texto) => {
            setRecado(texto);
            aoEntrar?.();
          }}
        />
      ) : ponteDaMidia() ? (
        <PeloComputador t={t} idioma={idioma} />
      ) : (
        <PeloSite t={t} idioma={idioma} />
      )}
    </div>
  );
}

export function JanelaDaMidia({ fechar, ...p }: PropsDaMidia & { readonly fechar: () => void }) {
  return (
    <Janela titulo={p.t('nucleo.midia.titulo')} t={p.t} fechar={fechar}>
      <PorMidia {...p} semTitulo />
    </Janela>
  );
}

const SOME_DEPOIS = 12_000;

/** O aviso da troca sozinha: está trocando, já pode tirar, ou o que deu errado. Um pedido de entrada também aparece aqui. */
export function AvisoDaTroca({ t }: { t: T }) {
  const { midias, pedidos } = useTroca();
  const [fechado, setFechado] = useState('');
  const m = midias.find((x) => x.fase === 'trocando') ?? midias.find((x) => x.escolhida && x.fase !== 'parada');
  const q = pedidos[0];
  const qual = q ? `pedido ${q.arquivo}` : m ? `${m.id} ${m.fase}` : '';
  // só some sozinho o que deu certo. A mídia que saiu e voltou avisa de novo
  useEffect(() => {
    if (!qual) setFechado('');
    if (!qual || q || m?.fase !== 'pronta') return;
    const id = setTimeout(() => setFechado(qual), SOME_DEPOIS);
    return () => clearTimeout(id);
  }, [qual]);
  if (!qual || qual === fechado) return null;
  const incompleta = !q && (m?.fase === 'falta' || m?.fase === 'saiu');
  return (
    <div class="ekf-aviso-midia" role="status" data-teste="aviso-midia" data-fase={q ? 'pedido' : m?.fase}>
      <p>{q ? t('nucleo.midia.aprovar.titulo', { nome: q.nome }) : textoDaFase(t, m!)}</p>
      <div class="ekf-linha">
        {q && (
          <button type="button" class="ekf-botao principal" onClick={() => (setFechado(qual), abrirPorMidia(t))}>
            {t('nucleo.midia.aprovar.ver')}
          </button>
        )}
        {incompleta && (
          <button type="button" class="ekf-botao principal" onClick={() => (setFechado(qual), abrirPorMidia(t))}>
            {t('nucleo.midia.ver')}
          </button>
        )}
        {(q || m?.fase !== 'trocando') && (
          <button type="button" class="ekf-botao" onClick={() => (setFechado(qual), m?.fase === 'saiu' && void pararTrocaDeTodos(m.id))}>
            {t('nucleo.fechar')}
          </button>
        )}
      </div>
    </div>
  );
}
