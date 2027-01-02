// SPDX-License-Identifier: MPL-2.0

/**
 * Entrar, criar conta, esqueci a senha e senha nova: os mesmos em todo app que
 * usa o "online" (o Maker, o castelo). A conta é uma só no site inteiro.
 * O Vernákula tem a tela de entrar dele e usa este formulário para criar conta e no convite.
 */
import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { abrirPorMidia, sincroniaPorMidia } from './abrir-por-midia.tsx';
import { ambienteFechado } from './ambiente.ts';
import { site } from './enderecos.ts';
import { PassosDoCadastro } from './Cadastro.tsx';
import * as chaves from './chaves.ts';
import { criarConta, entrar, modoDoCadastro, pedirCadastro, redefinir, redefinirComKit, type ModoDoCadastro } from './chaves.ts';
import { mostrarSituacao } from './Chaves.tsx';
import { contaAtual, esqueciSenha, type Conta } from './ponte.ts';
import { ErroDeRede, EscolhaDoServidor, lerServidorDoDesktop } from './ServidorDoDesktop.tsx';
import { tentar } from './tentar.ts';
import type { T } from './tipos.ts';

/** Os códigos com texto em `nucleo.conta.erro.<código>` (os da conta de sempre e os das chaves, X2). */
const ERROS = new Set([
  'dados', 'vazio', 'email', 'senha_curta', 'email_usado', 'bloqueado', 'email_desligado', 'codigo_invalido', 'rede',
  'senha_atual', 'antiga', 'versao', 'chaves', 'sem_sodium', 'kdf', 'assinatura', 'revogado', 'trancado', 'rebaixado', 'cofre',
  'kit_quantidade', 'kit_palavra', 'kit_conferencia', 'kit_outra_pessoa', 'sem_copia', 'pedido_vencido', 'cancelado',
  'nao_trancado', 'muitos', 'prova', 'outra_pessoa', 'nome', 'codigo_errado', 'codigo_recusado', 'servidor_antigo', 'recente',
  'espera', 'tirado', 'sem_aparelho', 'nao_existe', 'aparelho_alheio', 'kit_conta', 'codigo_servidor', 'inesperado',
  'outro_servidor', 'conta_daqui', 'conta_mudou', 'email_recente', 'geracao',
]);
/** A chave do texto de um código de erro da conta (para quem guarda o aviso como chave, como o Vernákula). */
export function chaveDoErro(codigo: string): string {
  return ERROS.has(codigo) ? `nucleo.conta.erro.${codigo}` : 'nucleo.erro.servidor';
}
/** O texto de um código de erro da conta (o que não tem texto vira "algo deu errado no servidor"). */
export function textoDoErro(t: T, codigo: string, extra: Record<string, unknown> = {}): string {
  return t(chaveDoErro(codigo), { minutos: Number(extra['minutos'] ?? 15), restam: Number(extra['restam'] ?? 0), data: dataDoErro(extra['ate']), para: String(extra['para'] ?? '') });
}

/** A data de um erro que diz "só a partir de" (`espera`, X2c-4: `ate` em milissegundos), para ler. */
function dataDoErro(ate: unknown): string {
  if (typeof ate !== 'number' || !Number.isFinite(ate)) return '';
  try {
    return new Intl.DateTimeFormat(typeof document === 'undefined' ? 'pt-BR' : document.documentElement.lang || 'pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ate));
  } catch {
    return new Date(ate).toLocaleString();
  }
}

/**
 * A barra "Protegendo a sua senha" (o Argon2id leva alguns segundos; `fracao` de 0 a 1, ou `null` = escondida). Cheia, ela dá lugar ao passo
 * seguinte, que é falar com o servidor (M1c); `soAqui` = depois da senha não vem servidor nenhum.
 */
export function BarraDaSenha({ t, fracao, soAqui }: { t: T; fracao: number | null; soAqui?: boolean }) {
  if (fracao === null) return null;
  if (fracao >= 1 && !soAqui) return <Andamento texto={t('nucleo.conta.servidor')} demora={t('nucleo.conta.servidor.demora')} />;
  const pct = Math.round(Math.min(1, Math.max(0, fracao)) * 100);
  return (
    <div class="ekf-barra-senha" role="status">
      <span id="ekf-barra-senha-rotulo">{t('nucleo.conta.protegendo')}</span>
      <div class="ekf-barra" role="progressbar" aria-labelledby="ekf-barra-senha-rotulo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <small>{t('nucleo.conta.protegendo.dica')}</small>
    </div>
  );
}

const DEMORA = 12_000;

/** O que se está esperando, sem barra porque não há como medir; passado um tempo, `demora` diz o que a pessoa pode fazer. */
export function Andamento({ texto, demora }: { texto: string; demora: string }) {
  const [tarde, setTarde] = useState(false);
  useEffect(() => {
    setTarde(false);
    const id = setTimeout(() => setTarde(true), DEMORA);
    return () => clearTimeout(id);
  }, [texto]);
  return (
    <div class="ekf-barra-senha" role="status" data-teste="andamento">
      <span>{texto}</span>
      {tarde && <small>{demora}</small>}
    </div>
  );
}

export type ModoConta = 'entrar' | 'criar' | 'esqueci';

let antesDoFormulario: ((modo: ModoConta) => VNode | null) | null = null;
/**
 * Um pedaço a mais ANTES do formulário de entrar e de criar conta, em todo lugar onde ele aparece
 * (a tela inicial do app, o botão da conta no topo). A casca do computador do Writer põe aqui o
 * "Servidor: ekfrase.com / Outro…" (no site não há: o navegador esbarra no CORS). Sem nada definido, os apps do Ekfrase
 * Desktop mostram a escolha do servidor do Desktop inteiro (D5, `EscolhaDoServidor`; no site ela é vazia).
 */
export function definirAntesDoEntrar(f: ((modo: ModoConta) => VNode | null) | null): void {
  antesDoFormulario = f;
}

export function FormConta({
  t,
  app,
  idioma,
  inicial = 'entrar',
  podeCriar,
  emailInicial = '',
  convite,
  aoEntrar,
}: {
  t: T;
  /** O app de onde a pessoa vem (o e-mail de "esqueci a senha" sai com a cara dele). */
  app: string;
  idioma: string;
  inicial?: ModoConta;
  podeCriar: boolean;
  /** O e-mail já preenchido (o do convite de uma escola). */
  emailInicial?: string;
  /**
   * O código do convite de escola (o Vernákula): criar conta com ele cria na hora, sem outro e-mail (o convite já
   * provou o e-mail, que tem de ser o dele).
   */
  convite?: string;
  aoEntrar: (c: Conta) => void;
}) {
  const [modo, setModo] = useState<ModoConta>(inicial);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState(emailInicial);
  const [senha, setSenha] = useState('');
  const [lembrar, setLembrar] = useState(true);
  const [robo, setRobo] = useState('');
  const [erro, setErro] = useState('');
  // o pedido não chegou ao servidor: no Desktop, o erro diz qual servidor e deixa trocar (D5)
  const [semRede, setSemRede] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [progresso, setProgresso] = useState<number | null>(null);
  // X2c-2: como o servidor cria conta. "email" = em dois passos (sem a senha no primeiro); "direto" = na hora;
  // "codigo" = na hora, com o código que quem cuida do servidor passou (X13)
  const [cadastro, setCadastro] = useState<ModoDoCadastro | null>(null);
  const [codigo, setCodigo] = useState('');
  // o passo 1 foi: a espera pelo código (o nome e o e-mail pedidos)
  const [pedido, setPedido] = useState<{ nome: string; email: string } | null>(null);
  // este servidor não manda e-mail: a senha nova sai do kit de recuperação
  const [peloKit, setPeloKit] = useState(false);
  const comSenha = modo !== 'criar' || Boolean(convite) || cadastro === 'direto' || cadastro === 'codigo';
  const comCodigo = modo === 'criar' && !convite && cadastro === 'codigo';

  useEffect(() => {
    if (modo === 'criar' && !convite && cadastro === null) void modoDoCadastro().then((r) => r.ok && setCadastro(r.modo));
  }, [modo, convite, cadastro]);

  // D5: no Desktop, o e-mail que já entrou noutro app vem preenchido (falta só a senha)
  useEffect(() => {
    if (!emailInicial) void lerServidorDoDesktop().then((s) => s?.email && setEmail((e) => e || s.email));
  }, []);

  const falhou = (codigo: string, extra: Record<string, unknown>): void => {
    setSemRede(codigo === 'rede');
    setErro(textoDoErro(t, codigo, extra));
  };

  const trocar = (m: ModoConta) => {
    setModo(m);
    setPeloKit(false);
    setErro('');
    setAviso('');
  };

  const antes = antesDoFormulario ? antesDoFormulario(modo) : modo === 'esqueci' ? null : <EscolhaDoServidor t={t} />;
  if (modo === 'criar' && pedido) {
    return (
      <>
        {antes}
        <PassosDoCadastro t={t} app={app} idioma={idioma} nome={pedido.nome} email={pedido.email} aoEntrar={aoEntrar} aoVoltar={() => (setPedido(null), setErro(''))} />
      </>
    );
  }

  if (modo === 'esqueci' && peloKit) return <FormSenhaPeloKit t={t} idioma={idioma} aoEntrar={aoEntrar} aoVoltar={() => trocar('entrar')} />;

  async function enviar(e: Event) {
    e.preventDefault();
    // lê do próprio formulário: o preenchimento automático de senha nem sempre avisa o campo
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const v = (k: string) => String(f.get(k) ?? '');
    const email = v('email').trim();
    const senha = v('senha');
    setErro('');
    setOcupado(true);
    if (modo === 'esqueci') {
      const r = await esqueciSenha(email, app, idioma);
      setOcupado(false);
      if (r.ok) setAviso(t('nucleo.conta.esqueci.enviado'));
      else if (r.erro === 'email_desligado' && r['kit'] === true) setPeloKit(true);
      else falhou(r.erro, r);
      return;
    }
    const o = { idioma, aoProgredir: setProgresso };
    if (modo === 'criar' && !convite) {
      // o servidor pode ter mudado (a casca do Writer: "Servidor: Outro…"): pergunta de novo
      const m = await modoDoCadastro();
      if (!m.ok) {
        setOcupado(false);
        return falhou(m.erro, m);
      }
      setCadastro(m.modo);
      if (m.modo === 'email') {
        const p = await pedirCadastro({ nome: v('nome').trim(), email, idioma, app, site: v('site') });
        setOcupado(false);
        if (!p.ok) return falhou(p.erro, p);
        if (p.modo === 'email') return setPedido({ nome: v('nome').trim(), email: email.toLowerCase() });
        setCadastro('direto');
        return; // um servidor que mudou de ideia: o campo da senha aparece
      }
      if (!comSenha || (m.modo === 'codigo') !== comCodigo) {
        setOcupado(false);
        return; // o servidor cria na hora: agora o campo da senha (e o do código, se ele pede) aparece
      }
      if (comCodigo && !v('codigo').trim()) {
        setOcupado(false);
        return falhou('codigo_servidor', {}); // antes de a senha levar segundos para ser protegida
      }
    }
    const r = await tentar(() =>
      modo === 'entrar'
        ? entrar(email, senha, { ...o, lembrar })
        : criarConta({ nome: v('nome').trim(), email, senha, idioma, site: v('site'), app, ...(convite ? { convite } : {}), ...(comCodigo ? { codigo: v('codigo').trim() } : {}) }, o),
    );
    setOcupado(false);
    setProgresso(null);
    if (r.ok) {
      aoEntrar(r.conta);
      mostrarSituacao(t, r.situacao, idioma); // o kit (a pessoa nasceu) ou o cofre trancado, por cima de tudo
    } else falhou(r.erro, r);
  }

  return (
    <>
      {antes}
      <form ref={form} class="ekf-form" onSubmit={enviar} noValidate>
        {modo === 'esqueci' && <p class="ekf-dica">{t('nucleo.conta.esqueci.explicacao')}</p>}
        {modo === 'criar' && (
          <label class="ekf-campo">
            <span>{t('nucleo.conta.nome')}</span>
            <input name="nome" autoComplete="name" required maxLength={150} value={nome} onInput={(e) => setNome(e.currentTarget.value)} />
          </label>
        )}
        <label class="ekf-campo">
          <span>{t('nucleo.conta.email')}</span>
          <input name="email" type="email" autoComplete={modo === 'criar' ? 'email' : 'username'} required value={email} onInput={(e) => setEmail(e.currentTarget.value)} />
        </label>
        {modo === 'criar' && !comSenha && <p class="ekf-dica">{t('nucleo.cadastro.passo1')}</p>}
        {modo !== 'esqueci' && comSenha && (
          <label class="ekf-campo">
            <span>{t('nucleo.conta.senha')}</span>
            <input
              name="senha"
              type="password"
              autoComplete={modo === 'criar' ? 'new-password' : 'current-password'}
              required
              {...(modo === 'criar' ? { minLength: 8 } : {})}
              value={senha}
              onInput={(e) => setSenha(e.currentTarget.value)}
            />
            {modo === 'criar' && <small>{t('nucleo.conta.senha.ajuda')}</small>}
          </label>
        )}
        {comCodigo && (
          <label class="ekf-campo">
            <span>{t('nucleo.conta.codigo_servidor')}</span>
            <input name="codigo" autoComplete="off" autoCapitalize="characters" spellcheck={false} required maxLength={40} value={codigo} onInput={(e) => setCodigo(e.currentTarget.value)} />
            <small>{t('nucleo.conta.codigo_servidor.ajuda')}</small>
          </label>
        )}
        {modo === 'entrar' && comSenha && (
          <label class="ekf-lembrar">
            <input type="checkbox" name="lembrar" checked={lembrar} onChange={(e) => setLembrar(e.currentTarget.checked)} />
            <span>{t('nucleo.conta.lembrar')}</span>
          </label>
        )}
        {modo === 'criar' && (
          // armadilha de robô: gente não vê nem preenche este campo
          <label class="ekf-robo" aria-hidden="true">
            <span>site</span>
            <input name="site" tabIndex={-1} autoComplete="off" value={robo} onInput={(e) => setRobo(e.currentTarget.value)} />
          </label>
        )}
        {modo === 'criar' && (
          <p class="ekf-aceite">
            {t('nucleo.conta.aceite.antes')}
            {ambienteFechado() ? (
              <>
                {t('nucleo.rodape.termos')}
                {t('nucleo.conta.aceite.e')}
                {t('nucleo.conta.aceite.privacidade')}
                {t('nucleo.conta.aceite.fechado')}
              </>
            ) : (
              <>
                <a href={site.pagina('termos')} target="_blank" rel="noopener">
                  {t('nucleo.rodape.termos')}
                </a>
                {t('nucleo.conta.aceite.e')}
                <a href={site.pagina('privacidade')} target="_blank" rel="noopener">
                  {t('nucleo.conta.aceite.privacidade')}
                </a>
                .
              </>
            )}
          </p>
        )}
        <BarraDaSenha t={t} fracao={progresso} />
        {erro && semRede && <ErroDeRede t={t} texto={erro} aoTentar={() => form.current?.requestSubmit()} />}
        {erro && !semRede && (
          <p class="ekf-erro" role="alert">
            {erro}
          </p>
        )}
        {aviso && (
          <p class="ekf-ok" role="status">
            {aviso}
          </p>
        )}
        <div class="ekf-linha">
          <button type="submit" class="ekf-botao principal" disabled={ocupado} aria-busy={ocupado}>
            {t(modo === 'criar' && !comSenha ? 'nucleo.cadastro.continuar' : `nucleo.conta.${modo}.botao`)}
          </button>
        </div>
        <p class="ekf-trocar">
          {modo === 'entrar' && (
            <>
              {sincroniaPorMidia() && chaves.aparelhoParaDocumentos() === null && (
                <button
                  type="button"
                  class="ekf-link"
                  data-teste="entrar-por-midia"
                  onClick={() =>
                    abrirPorMidia(t, {
                      idioma,
                      aoEntrar: () => {
                        const c = contaAtual();
                        if (!c.carregando && c.conta) aoEntrar(c.conta);
                      },
                    })
                  }
                >
                  {t('nucleo.midia.entrar.link')}
                </button>
              )}
              <button type="button" class="ekf-link" onClick={() => trocar('esqueci')}>
                {t('nucleo.conta.esqueci.link')}
              </button>
              {podeCriar && (
                <button type="button" class="ekf-link" onClick={() => trocar('criar')}>
                  {t('nucleo.conta.criar.link')}
                </button>
              )}
            </>
          )}
          {modo !== 'entrar' && (
            <button type="button" class="ekf-link" onClick={() => trocar('entrar')}>
              {t('nucleo.conta.entrar.link')}
            </button>
          )}
        </p>
      </form>
    </>
  );
}

/** A senha nova pelo kit de recuperação, num servidor que não manda e-mail. Já entra. */
function FormSenhaPeloKit({ t, idioma, aoEntrar, aoVoltar }: { t: T; idioma: string; aoEntrar: (c: Conta) => void; aoVoltar: () => void }) {
  const [palavras, setPalavras] = useState('');
  const [nova, setNova] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [progresso, setProgresso] = useState<number | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  // o formulário do e-mail deu lugar a este
  useEffect(() => campo.current?.focus(), []);
  return (
    <form
      class="ekf-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        setErro('');
        setOcupado(true);
        const r = await tentar(() => redefinirComKit(palavras, nova, { idioma, aoProgredir: setProgresso }));
        setOcupado(false);
        setProgresso(null);
        if (r.ok) {
          aoEntrar(r.conta);
          mostrarSituacao(t, r.situacao, idioma);
        } else setErro(textoDoErro(t, r.erro, r));
      }}
    >
      <p class="ekf-dica">{t('nucleo.conta.kit.explicacao')}</p>
      <label class="ekf-campo">
        <span>{t('nucleo.chaves.trancado.kit.campo')}</span>
        <textarea ref={campo} rows={4} autoComplete="off" autoCapitalize="none" spellcheck={false} required value={palavras} onInput={(e) => setPalavras(e.currentTarget.value)} />
        <small>{t('nucleo.chaves.trancado.kit.dica')}</small>
      </label>
      <label class="ekf-campo">
        <span>{t('nucleo.conta.senha_nova')}</span>
        <input type="password" autoComplete="new-password" required minLength={8} value={nova} onInput={(e) => setNova(e.currentTarget.value)} />
        <small>{t('nucleo.conta.senha.ajuda')}</small>
      </label>
      <BarraDaSenha t={t} fracao={progresso} />
      {erro && (
        <p class="ekf-erro" role="alert">
          {erro}
        </p>
      )}
      <div class="ekf-linha">
        <button type="submit" class="ekf-botao principal" disabled={ocupado} aria-busy={ocupado}>
          {t('nucleo.conta.senha_nova.botao')}
        </button>
      </div>
      <p class="ekf-dica">{t('nucleo.conta.kit.sem')}</p>
      <p class="ekf-trocar">
        <button type="button" class="ekf-link" onClick={aoVoltar}>
          {t('nucleo.conta.entrar.link')}
        </button>
      </p>
    </form>
  );
}

/** A senha nova, pelo link do e-mail (`#/redefinir/<código>`). Já entra. */
export function FormRedefinir({ t, codigo, idioma, aoEntrar }: { t: T; codigo: string; idioma?: string; aoEntrar: (c: Conta) => void }) {
  const [nova, setNova] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [progresso, setProgresso] = useState<number | null>(null);
  return (
    <form
      class="ekf-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        setErro('');
        setOcupado(true);
        const r = await tentar(() => redefinir(codigo, nova, { aoProgredir: setProgresso, ...(idioma ? { idioma } : {}) }));
        setOcupado(false);
        setProgresso(null);
        if (r.ok) {
          aoEntrar(r.conta);
          // a conta de antes nasce com o kit; a que já tinha chaves fica com o cofre trancado
          mostrarSituacao(t, r.situacao, idioma);
        } else setErro(textoDoErro(t, r.erro, r));
      }}
    >
      <label class="ekf-campo">
        <span>{t('nucleo.conta.senha_nova')}</span>
        <input type="password" autoComplete="new-password" required minLength={8} value={nova} onInput={(e) => setNova(e.currentTarget.value)} />
        <small>{t('nucleo.conta.senha.ajuda')}</small>
      </label>
      <BarraDaSenha t={t} fracao={progresso} />
      {erro && (
        <p class="ekf-erro" role="alert">
          {erro}
        </p>
      )}
      <div class="ekf-linha">
        <button type="submit" class="ekf-botao principal" disabled={ocupado}>
          {t('nucleo.conta.senha_nova.botao')}
        </button>
      </div>
    </form>
  );
}
