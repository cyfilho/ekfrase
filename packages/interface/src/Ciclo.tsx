// SPDX-License-Identifier: MPL-2.0

/**
 * AS TELAS DO CICLO DE VIDA DOS DOCUMENTOS (AP-3; `docs/ARQUITETURA.md` §6.8, `docs/protocolo/ciclo/`), iguais em todo app:
 * - `FaixaDeConflitos`: o aviso de que há algo para responder, com o botão que abre a janela "Resolver conflitos";
 * - `ResolverConflitos`: as perguntas deste aparelho (manter ou apagar; guardar uma cópia ou deixar apagar);
 * - `Lixeira`: o que a pessoa apagou neste app, com restaurar, apagar de vez e o que falta das 48 h;
 * - `ApagarEspaco`: a pergunta antes de apagar uma história ou um mundo inteiro, com quantas pessoas escreveram.
 *
 * Quem decide e faz é o `CicloDoEspaco` do `packages/sincronia`; aqui só se desenha. O app passa os ciclos dele (um por
 * espaço) e o índice da pessoa. Nenhum texto aqui: as chaves são `nucleo.ciclo.*`, escolhidas no `ciclo-textos.ts`.
 */
import type { CicloDoEspaco, DetalhesDaPergunta, IndiceDoCiclo, Pergunta, RespostaDaPessoa } from '@ekfrase/sincronia';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { listarAparelhos } from './chaves.ts';
import { coisaDoApp, dataEHora, juntarLotes, textoDaPergunta, textoDoPrazo, type LoteNaLixeira, type NomesDoCiclo } from './ciclo-textos.ts';
import { Janela } from './Janela.tsx';
import type { T } from './tipos.ts';

/** O que as telas usam do `CicloDoEspaco`. */
export type CicloNasTelas = Pick<CicloDoEspaco, 'espaco' | 'lixeira' | 'perguntas' | 'detalhes' | 'responder' | 'restaurar' | 'apagarDeVez' | 'aoMudar'>;

export interface DadosDoCicloNasTelas {
  readonly t: T;
  readonly idioma: string;
  /** Os ciclos dos espaços do app (o Notas tem um; o Writer, um por história). */
  readonly ciclos: readonly CicloNasTelas[];
  readonly indice: Pick<IndiceDoCiclo, 'aoMudar'>;
}

export interface OpcoesDosConflitos extends DadosDoCicloNasTelas {
  /** A pessoa deste aparelho (endereço). */
  readonly eu: string;
  /** Sem os aparelhos, a tela os pede à conta. */
  readonly nomes?: NomesDoCiclo;
}

const MINUTO = 60_000;

/** Redesenha quando algum ciclo ou o índice muda e a cada minuto (as horas que faltam). */
function useCiclos({ ciclos, indice }: Pick<DadosDoCicloNasTelas, 'ciclos' | 'indice'>): void {
  const [, mudou] = useState(0);
  useEffect(() => {
    const redesenhar = () => mudou((n) => n + 1);
    const parar = [indice.aoMudar(redesenhar), ...ciclos.map((c) => c.aoMudar(redesenhar))];
    const relogio = setInterval(redesenhar, MINUTO);
    return () => {
      for (const f of parar) f();
      clearInterval(relogio);
    };
  }, [indice, ...ciclos]);
}

/** Os nomes dos aparelhos da pessoa (com o certificado conferido), também dos que saíram; sem conta ou sem internet, nenhum. */
function useAparelhos(dados: NomesDoCiclo['aparelhos'], precisa: boolean): NomesDoCiclo['aparelhos'] {
  const [nomes, setNomes] = useState<Record<string, string>>({});
  useEffect(() => {
    if (dados || !precisa) return;
    let vivo = true;
    void listarAparelhos()
      .then((r) => vivo && r.ok && setNomes(Object.fromEntries(r.aparelhos.filter((a) => a.confere).map((a) => [a.endereco, a.nome]))))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [!dados, precisa]);
  return dados ?? nomes;
}

const chaveDe = (p: Pergunta): string => `${p.fim}.${p.aparelho}`;

/** Um recado que recebe o foco: a linha em que a pessoa estava acabou de sumir. */
function Recado({ texto }: { texto: string }) {
  const onde = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (texto) onde.current?.focus();
  }, [texto]);
  return texto ? (
    <p class="ekf-ok" role="status" tabIndex={-1} ref={onde}>
      {texto}
    </p>
  ) : null;
}

function Erro({ texto }: { texto: string }) {
  return texto ? (
    <p class="ekf-erro" role="alert">
      {texto}
    </p>
  ) : null;
}

// ---------- resolver conflitos ----------

function UmaPergunta({ o, ciclo, p, nomes, aoResponder }: { o: OpcoesDosConflitos; ciclo: CicloNasTelas; p: Pergunta; nomes: NomesDoCiclo; aoResponder: (texto: string) => void }) {
  const { t, idioma } = o;
  const [detalhes, setDetalhes] = useState<DetalhesDaPergunta | null>(null);
  const [ocupado, setOcupado] = useState<RespostaDaPessoa | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let vivo = true;
    void ciclo
      .detalhes(p)
      .then((d) => vivo && setDetalhes(d))
      .catch(() => vivo && setErro(t('nucleo.ciclo.erro')));
    return () => {
      vivo = false;
    };
  }, [ciclo, chaveDe(p), p.porque, p.manter]);
  if (!detalhes) return <li class="ekf-aparelho">{erro ? <Erro texto={erro} /> : <span role="status">{t('nucleo.carregando')}</span>}</li>;
  const texto = textoDaPergunta({ t, idioma, pergunta: p, detalhes, nomes, eu: o.eu });
  const responder = async (resposta: RespostaDaPessoa) => {
    setOcupado(resposta);
    setErro('');
    try {
      await ciclo.responder(p, resposta);
      aoResponder(t(`nucleo.ciclo.feito.${resposta}`, { nome: texto.nome }));
    } catch {
      setOcupado(null);
      setErro(t('nucleo.ciclo.erro'));
    }
  };
  const [fica, sai] = p.tipo === 'perguntar-copia' ? (['copia', 'deixar'] as const) : (['manter', 'apagar'] as const);
  return (
    <li class="ekf-aparelho ekf-conflito" data-pergunta={p.tipo} data-porque={p.porque ?? undefined}>
      <strong>{texto.nome}</strong>
      <p>{texto.pergunta}</p>
      <small>{texto.dica}</small>
      <Erro texto={erro} />
      <span class="ekf-linha">
        {[fica, sai].map((r) => (
          <button key={r} type="button" class={`ekf-botao${r === fica ? ' principal' : ''}`} disabled={ocupado !== null} aria-busy={ocupado === r} onClick={() => void responder(r)}>
            {t(`nucleo.ciclo.resposta.${r}`)}
          </button>
        ))}
      </span>
    </li>
  );
}

const perguntasDe = (ciclos: readonly CicloNasTelas[]) => ciclos.flatMap((ciclo) => ciclo.perguntas().map((p) => ({ ciclo, p }))).sort((a, b) => a.p.quando - b.p.quando);

/** As perguntas que este aparelho espera responder. Vai dentro da janela da `FaixaDeConflitos` ou numa tela do app. */
export function ResolverConflitos(o: OpcoesDosConflitos) {
  useCiclos(o);
  const { t } = o;
  const [recado, setRecado] = useState('');
  const perguntas = perguntasDe(o.ciclos);
  const aparelhos = useAparelhos(o.nomes?.aparelhos, perguntas.length > 0);
  const nomes: NomesDoCiclo = { ...o.nomes, ...(aparelhos ? { aparelhos } : {}) };
  return (
    <div class="ekf-secao" data-ekf-secao="conflitos">
      <Recado texto={recado} />
      {perguntas.length === 0 ? (
        <p class="ekf-dica">{t('nucleo.ciclo.conflitos.nenhum')}</p>
      ) : (
        <>
          <p class="ekf-dica">{t('nucleo.ciclo.conflitos.intro')}</p>
          <ul class="ekf-lista-chaves">
            {perguntas.map(({ ciclo, p }) => (
              <UmaPergunta key={chaveDe(p)} o={o} ciclo={ciclo} p={p} nomes={nomes} aoResponder={setRecado} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** O aviso no alto do app quando há algo para responder. Some sozinho quando não há. */
export function FaixaDeConflitos(o: OpcoesDosConflitos) {
  useCiclos(o);
  const { t } = o;
  const [aberta, setAberta] = useState(false);
  const quantas = perguntasDe(o.ciclos).length;
  return (
    <>
      {quantas > 0 && (
        <div class="ekf-faixa-ciclo" role="status">
          <span>{t('nucleo.ciclo.conflitos.faixa', { count: quantas })}</span>
          <button type="button" class="ekf-botao" onClick={() => setAberta(true)}>
            {t('nucleo.ciclo.conflitos.titulo')}
          </button>
        </div>
      )}
      {aberta && (
        <Janela titulo={t('nucleo.ciclo.conflitos.titulo')} t={t} fechar={() => setAberta(false)}>
          <ResolverConflitos {...o} />
        </Janela>
      )}
    </>
  );
}

// ---------- a lixeira ----------

/** O botão que pergunta antes, na própria linha. */
function ComPergunta({ t, botao, texto, sim, children, fazer }: { t: T; botao: string; texto: string; sim: string; children?: ComponentChildren; fazer: () => Promise<void> }) {
  const [perguntando, setPerguntando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const nao = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (perguntando) nao.current?.focus();
  }, [perguntando]);
  if (!perguntando) {
    return (
      <span class="ekf-linha">
        {children}
        <button type="button" class="ekf-botao" onClick={() => setPerguntando(true)}>
          {botao}
        </button>
      </span>
    );
  }
  return (
    <div class="ekf-secao">
      <p>{texto}</p>
      <span class="ekf-linha">
        <button
          type="button"
          class="ekf-botao principal"
          disabled={ocupado}
          aria-busy={ocupado}
          onClick={() => {
            setOcupado(true);
            void fazer().finally(() => (setOcupado(false), setPerguntando(false)));
          }}
        >
          {sim}
        </button>
        <button type="button" class="ekf-botao" ref={nao} disabled={ocupado} onClick={() => setPerguntando(false)}>
          {t('nucleo.cancelar')}
        </button>
      </span>
    </div>
  );
}

/** A lixeira do app. `children`: o que o app ainda precisa mostrar ali (a nota apagada antes das 48 h, por exemplo). */
export function Lixeira({ classe = 'ekf-secao', children, ...o }: DadosDoCicloNasTelas & { readonly classe?: string; readonly children?: ComponentChildren }) {
  useCiclos(o);
  const { t, idioma, ciclos } = o;
  const [recado, setRecado] = useState('');
  const [erro, setErro] = useState('');
  const agora = Date.now();
  // o que tem uma pergunta aberta se resolve nela
  const itens = ciclos.flatMap((c) => {
    const comPergunta = new Set(c.perguntas().map((p) => p.doc));
    return c.lixeira().filter((x) => !comPergunta.has(x.doc));
  });
  const lotes = juntarLotes(itens);
  const nomeDe = (l: LoteNaLixeira) => l.nome || t('nucleo.ciclo.sem_nome');
  const fazer = async (quais: readonly LoteNaLixeira[], f: (c: CicloNasTelas, docs: readonly string[]) => Promise<void>, pronto: string) => {
    setErro('');
    setRecado('');
    try {
      for (const l of quais) {
        const ciclo = ciclos.find((c) => c.espaco === l.espaco);
        if (ciclo) await f(ciclo, l.docs);
      }
      setRecado(pronto);
    } catch (e) {
      // as 48 h passaram na nuvem com a tela aberta
      const tarde = (e as { codigo?: unknown } | null)?.codigo === 'definitivo';
      setErro(t(tarde ? 'nucleo.ciclo.lixeira.tarde' : 'nucleo.ciclo.erro'));
    }
  };
  return (
    <section class={classe} data-ekf-secao="lixeira">
      <h2>{t('nucleo.ciclo.lixeira.titulo')}</h2>
      <div class="ekf-secao">
        <p class="ekf-dica">{t('nucleo.ciclo.lixeira.dica')}</p>
        <Recado texto={recado} />
        <Erro texto={erro} />
        {lotes.length === 0 && !children && <p class="ekf-dica">{t('nucleo.ciclo.lixeira.vazia')}</p>}
        {lotes.length > 1 && (
          <ComPergunta
            t={t}
            botao={t('nucleo.ciclo.lixeira.esvaziar')}
            texto={t('nucleo.ciclo.lixeira.esvaziar.texto', { count: lotes.reduce((n, l) => n + l.quantos, 0) })}
            sim={t('nucleo.ciclo.lixeira.de_vez.sim')}
            fazer={() => fazer(lotes, (c, docs) => c.apagarDeVez(docs), t('nucleo.ciclo.lixeira.esvaziada'))}
          />
        )}
        {lotes.length > 0 && (
          <ul class="ekf-lista-chaves">
            {lotes.map((l) => (
              <li key={`${l.espaco} ${l.lote}`} class="ekf-aparelho" data-lote={l.quantos}>
                <span class="ekf-aparelho-nome">
                  <strong>{nomeDe(l)}</strong>
                  {l.quantos > 1 && <span class="ekf-etiqueta">{t('nucleo.ciclo.lixeira.mais', { count: l.quantos - 1 })}</span>}
                </span>
                <small>
                  {t('nucleo.ciclo.lixeira.apagado', { data: dataEHora(idioma, l.quando) })} · {textoDoPrazo(t, l.quando, agora)}
                </small>
                <ComPergunta
                  t={t}
                  botao={t('nucleo.ciclo.lixeira.de_vez')}
                  texto={t('nucleo.ciclo.lixeira.de_vez.texto', { nome: nomeDe(l) })}
                  sim={t('nucleo.ciclo.lixeira.de_vez.sim')}
                  fazer={() => fazer([l], (c, docs) => c.apagarDeVez(docs), t('nucleo.ciclo.feito.apagar', { nome: nomeDe(l) }))}
                >
                  <button type="button" class="ekf-botao principal" onClick={() => void fazer([l], (c, docs) => c.restaurar(docs), t('nucleo.ciclo.lixeira.restaurado', { nome: nomeDe(l) }))}>
                    {t('nucleo.ciclo.lixeira.restaurar')}
                  </button>
                </ComPergunta>
              </li>
            ))}
          </ul>
        )}
        {children}
      </div>
    </section>
  );
}

// ---------- apagar uma história ou um mundo inteiro ----------

/**
 * A pergunta antes de apagar um espaço inteiro. Só a pessoa dona chega aqui. Diz quantas outras pessoas escreveram, porque
 * cada uma poderá guardar uma cópia. `aoApagar` roda depois de apagado. `children`: o que o app ainda precisa dizer ali (para
 * onde vão as ideias da história, por exemplo).
 */
export function ApagarEspaco({
  t,
  ciclo,
  app,
  nome,
  fechar,
  aoApagar,
  children,
}: {
  readonly t: T;
  readonly ciclo: Pick<CicloDoEspaco, 'escritores' | 'apagarEspaco'>;
  readonly app: string;
  readonly nome: string;
  readonly fechar: () => void;
  readonly aoApagar?: () => void;
  readonly children?: ComponentChildren;
}) {
  /** `null` = ainda conferindo; `falhou` = não se sabe quantas, e o aviso diz isso. */
  const [escreveram, setEscreveram] = useState<number | 'falhou' | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let vivo = true;
    void ciclo
      .escritores()
      .then((e) => vivo && setEscreveram(e.length))
      .catch(() => vivo && setEscreveram('falhou'));
    return () => {
      vivo = false;
    };
  }, [ciclo]);
  const coisa = coisaDoApp(app);
  const oNome = nome || t('nucleo.ciclo.sem_nome');
  return (
    <Janela titulo={t('nucleo.ciclo.apagar.titulo', { nome: oNome })} t={t} fechar={() => !ocupado && fechar()}>
      <div class="ekf-secao" data-ekf-secao="apagar-espaco">
        <p class="ekf-paragrafo">{t(`nucleo.ciclo.apagar.texto.${coisa}`)}</p>
        {children}
        {escreveram === null && (
          <p class="ekf-dica" role="status">
            {t('nucleo.ciclo.apagar.conferindo')}
          </p>
        )}
        {escreveram !== null && escreveram !== 0 && (
          <p class="ekf-aviso" role="status">
            {escreveram === 'falhou' ? t('nucleo.ciclo.apagar.falhou') : t(`nucleo.ciclo.apagar.escreveram.${coisa}`, { count: escreveram })}
          </p>
        )}
        <Erro texto={erro} />
        <span class="ekf-linha">
          <button
            type="button"
            class="ekf-botao principal"
            disabled={ocupado || escreveram === null}
            aria-busy={ocupado}
            onClick={async () => {
              setOcupado(true);
              setErro('');
              try {
                await ciclo.apagarEspaco(nome);
              } catch {
                setOcupado(false);
                return setErro(t('nucleo.ciclo.erro'));
              }
              aoApagar?.();
              fechar();
            }}
          >
            {t('nucleo.ciclo.apagar.sim')}
          </button>
          <button type="button" class="ekf-botao" disabled={ocupado} onClick={fechar}>
            {t('nucleo.cancelar')}
          </button>
        </span>
      </div>
    </Janela>
  );
}
