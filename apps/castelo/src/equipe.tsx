// SPDX-License-Identifier: MPL-2.0

/**
 * A área da equipe do Ekfrase (`ekfrase.com/equipe`): só quem cuida do site vê. Quatro abas:
 * o feedback recebido (feedback.tsx), os pedidos de cadastro de escola (aprovar ou recusar, com
 * e-mail para quem pediu: DEC-P059), as escolas do site (arquivar ou trazer de volta) e o painel (P1: as contas, sem
 * data, IP nem aparelho de ninguém; P2: as visitas, contadas pela ponte sem cookie).
 */
import { marcarNaoContar, naoContarEsteNavegador, ponte, useConta, type T } from '@ekfrase/interface';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';

export type AbaEquipe = 'feedback' | 'pedidos' | 'escolas' | 'painel';
const ABAS: readonly AbaEquipe[] = ['feedback', 'pedidos', 'escolas', 'painel'];

/** As abas da área da equipe (links: o Voltar do navegador funciona). */
export function AbasEquipe({ t, aba }: { t: T; aba: AbaEquipe }) {
  return (
    <nav class="abas" aria-label={t('castelo.equipe.titulo')}>
      {ABAS.map((a) => (
        <a key={a} class="botao pequeno" href={a === 'feedback' ? '/equipe' : `/equipe/${a}`} aria-pressed={aba === a}>
          {t(`castelo.equipe.aba.${a}`)}
        </a>
      ))}
    </nav>
  );
}

/** Só a equipe passa; quem não é vê o aviso. */
function SoEquipe({ t, children }: { t: T; children: ComponentChildren }) {
  const { conta, carregando } = useConta();
  if (carregando) return <main class="portal"><p>{t('nucleo.carregando')}</p></main>;
  if (!conta?.equipe) {
    return (
      <main class="portal estreito">
        <section class="painel">
          <h1>{t('castelo.equipe.titulo')}</h1>
          <p>{t('castelo.feedback.so_equipe')}</p>
        </section>
      </main>
    );
  }
  return <>{children}</>;
}

const quando = (s: string) => new Date(s.replace(' ', 'T')).toLocaleString(document.documentElement.lang);
const textoDoErro = (t: T, erro: string) =>
  t(erro === 'rede' ? 'nucleo.erro.rede' : erro === 'decidido' ? 'castelo.equipe.erro.decidido' : 'nucleo.erro.servidor');

// ---------------------------------------------------------------- pedidos de escola

interface Pedido {
  id: number;
  nome: string;
  cidade: string;
  mensagem: string;
  situacao: 'aberto' | 'aprovado' | 'recusado';
  motivo: string | null;
  criado_em: string;
  decidido_em: string | null;
  quem: { nome: string; email: string };
}

export function PainelPedidos({ t }: { t: T }) {
  return (
    <SoEquipe t={t}>
      <Pedidos t={t} />
    </SoEquipe>
  );
}

function Pedidos({ t }: { t: T }) {
  const [todos, setTodos] = useState(false);
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(0);
  const [motivos, setMotivos] = useState<Record<number, string>>({});

  const carregar = async () => {
    const r = await ponte.pedir<{ pedidos: Pedido[] }>('GET', `equipe/pedidos?situacao=${todos ? 'todos' : 'aberto'}`);
    if (r.ok) setPedidos(r.pedidos);
    else setErro(textoDoErro(t, r.erro));
  };
  useEffect(() => void carregar(), [todos]);

  const decidir = async (p: Pedido, aprovar: boolean) => {
    if (aprovar && !confirm(t('castelo.equipe.pedidos.aprovar_confirma', { escola: p.nome, quem: p.quem.nome }))) return;
    setOcupado(p.id);
    setErro('');
    const r = await ponte.pedir('POST', `equipe/pedidos/${p.id}/${aprovar ? 'aprovar' : 'recusar'}`, aprovar ? {} : { motivo: motivos[p.id] ?? '' });
    setOcupado(0);
    if (!r.ok) setErro(textoDoErro(t, r.erro));
    void carregar();
  };

  return (
    <main class="portal feedback-painel">
      <h1>{t('castelo.equipe.titulo')}</h1>
      <AbasEquipe t={t} aba="pedidos" />
      <p class="dica">{t('castelo.equipe.pedidos.explicacao')}</p>
      <label class="marcar">
        <input type="checkbox" checked={todos} onChange={(e) => setTodos(e.currentTarget.checked)} />
        {t('castelo.equipe.pedidos.todos')}
      </label>
      {erro && <p class="erro">{erro}</p>}
      {pedidos && pedidos.length === 0 && <p>{t('castelo.equipe.pedidos.vazio')}</p>}
      <ul class="feedback-lista">
        {(pedidos ?? []).map((p) => (
          <li key={p.id} class="painel">
            <header>
              <strong>{p.nome}</strong>
              <span class={`selo ${p.situacao === 'aberto' ? 'ideia' : p.situacao === 'recusado' ? 'erro' : ''}`}>{t(`castelo.equipe.pedidos.situacao.${p.situacao}`)}</span>
              <small>{quando(p.criado_em)}</small>
            </header>
            <dl>
              <dt>{t('castelo.equipe.pedidos.cidade')}</dt>
              <dd>{p.cidade}</dd>
              <dt>{t('castelo.equipe.pedidos.quem')}</dt>
              <dd>
                {p.quem.nome} · <a href={`mailto:${p.quem.email}`}>{p.quem.email}</a>
              </dd>
            </dl>
            <p class="mensagem">{p.mensagem}</p>
            {p.motivo && <p class="dica">{t('castelo.equipe.pedidos.motivo', { motivo: p.motivo })}</p>}
            {p.situacao === 'aberto' && (
              <div class="decidir">
                <label>
                  {t('castelo.equipe.pedidos.motivo_rotulo')}
                  <textarea rows={2} maxLength={2000} value={motivos[p.id] ?? ''} onInput={(e) => setMotivos({ ...motivos, [p.id]: e.currentTarget.value })} />
                </label>
                <div class="acoes">
                  <button type="button" class="botao principal" disabled={ocupado === p.id} onClick={() => void decidir(p, true)}>
                    {t('castelo.equipe.pedidos.aprovar')}
                  </button>
                  <button type="button" class="botao" disabled={ocupado === p.id} onClick={() => void decidir(p, false)}>
                    {t('castelo.equipe.pedidos.recusar')}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}

// ---------------------------------------------------------------- escolas do site

interface EscolaSite {
  id: number;
  nome: string;
  criada_em: string;
  arquivada: boolean;
  pessoas: number;
  pendentes: number;
}

export function PainelEscolas({ t }: { t: T }) {
  return (
    <SoEquipe t={t}>
      <Escolas t={t} />
    </SoEquipe>
  );
}

function Escolas({ t }: { t: T }) {
  const [escolas, setEscolas] = useState<EscolaSite[] | null>(null);
  const [erro, setErro] = useState('');
  const carregar = async () => {
    const r = await ponte.pedir<{ escolas: EscolaSite[] }>('GET', 'equipe/escolas');
    if (r.ok) setEscolas(r.escolas);
    else setErro(textoDoErro(t, r.erro));
  };
  useEffect(() => void carregar(), []);

  const arquivar = async (e: EscolaSite) => {
    if (!e.arquivada && !confirm(t('castelo.equipe.escolas.arquivar_confirma', { escola: e.nome }))) return;
    const r = await ponte.pedir('POST', `equipe/escolas/${e.id}/arquivar`, { arquivada: !e.arquivada });
    if (!r.ok) setErro(textoDoErro(t, r.erro));
    void carregar();
  };

  return (
    <main class="portal feedback-painel">
      <h1>{t('castelo.equipe.titulo')}</h1>
      <AbasEquipe t={t} aba="escolas" />
      <p class="dica">{t('castelo.equipe.escolas.explicacao')}</p>
      {erro && <p class="erro">{erro}</p>}
      <ul class="feedback-lista">
        {(escolas ?? []).map((e) => (
          <li key={e.id} class={`painel${e.arquivada ? ' arquivada' : ''}`}>
            <header>
              <strong>{e.nome}</strong>
              {e.arquivada && <span class="selo">{t('castelo.equipe.escolas.arquivada')}</span>}
              <small>{t('castelo.equipe.escolas.desde', { data: quando(e.criada_em) })}</small>
            </header>
            <p>
              {t('castelo.equipe.escolas.pessoas', { count: e.pessoas })} · {t('castelo.equipe.escolas.pendentes', { count: e.pendentes })}
            </p>
            <div class="acoes">
              <button type="button" class="botao pequeno" onClick={() => void arquivar(e)}>
                {t(e.arquivada ? 'castelo.equipe.escolas.desarquivar' : 'castelo.equipe.escolas.arquivar')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}

// ---------------------------------------------------------------- painel: as contas (P1)

interface ResumoContas {
  total: number;
  meses: { mes: string; contas: number }[];
}
interface ContaDoPainel {
  nome: string;
  email: string;
  apps: string[];
  armazenamento: number;
  partes: Record<'documentos' | 'escrita' | 'nucleo' | 'perfil', number>;
}
interface PaginaDeContas {
  total: number;
  pagina: number;
  paginas: number;
  contas: ContaDoPainel[];
}

/** O painel da equipe (`/equipe/painel`): o crescimento do portal, sem dado sensível de ninguém (`COMECAR.md` §P). */
export function PainelContas({ t }: { t: T }) {
  return (
    <SoEquipe t={t}>
      <Contas t={t} />
    </SoEquipe>
  );
}

const lingua = () => document.documentElement.lang || 'pt-BR';

/** "2026-12" → "dezembro de 2026". */
const nomeDoMes = (mes: string) => {
  const [a, m] = mes.split('-').map(Number);
  return new Date(a!, m! - 1, 1).toLocaleDateString(lingua(), { month: 'long', year: 'numeric' });
};

/** Bytes em B, kB, MB ou GB. */
export function tamanhoLegivel(bytes: number): string {
  const unidades = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < unidades.length - 1) {
    n /= 1024;
    i++;
  }
  return new Intl.NumberFormat(lingua(), { style: 'unit', unit: unidades[i], unitDisplay: 'short', maximumFractionDigits: i ? 1 : 0 }).format(n);
}

function Contas({ t }: { t: T }) {
  const [resumo, setResumo] = useState<ResumoContas | null>(null);
  const [lista, setLista] = useState<PaginaDeContas | null>(null);
  const [busca, setBusca] = useState('');
  const [pagina, setPagina] = useState(1);
  const [erro, setErro] = useState('');

  useEffect(() => {
    void ponte.pedir<ResumoContas>('GET', 'equipe/contas/resumo').then((r) => (r.ok ? setResumo(r) : setErro(textoDoErro(t, r.erro))));
  }, []);
  useEffect(() => {
    const q = new URLSearchParams({ pagina: String(pagina) });
    if (busca) q.set('busca', busca);
    void ponte.pedir<PaginaDeContas>('GET', `equipe/contas?${q}`).then((r) => (r.ok ? setLista(r) : setErro(textoDoErro(t, r.erro))));
  }, [busca, pagina]);

  const buscar = (e: Event) => {
    e.preventDefault();
    const campo = (e.currentTarget as HTMLFormElement).elements.namedItem('busca') as HTMLInputElement;
    setBusca(campo.value.trim());
    setPagina(1);
  };
  const maior = Math.max(1, ...(resumo?.meses ?? []).map((m) => m.contas));

  return (
    <main class="portal feedback-painel painel-contas">
      <h1>{t('castelo.equipe.titulo')}</h1>
      <AbasEquipe t={t} aba="painel" />
      <p class="dica">{t('castelo.equipe.painel.explicacao')}</p>
      <Visitas t={t} />
      {erro && <p class="erro">{erro}</p>}

      {resumo && (
        <section class="painel" aria-labelledby="painel-resumo">
          <h2 id="painel-resumo">{t('castelo.equipe.painel.total', { count: resumo.total })}</h2>
          <h3>{t('castelo.equipe.painel.por_mes')}</h3>
          {resumo.meses.length === 0 ? (
            <p>{t('castelo.equipe.painel.nenhuma')}</p>
          ) : (
            <ul class="meses">
              {resumo.meses.map((m) => (
                <li key={m.mes}>
                  <span class="mes">{nomeDoMes(m.mes)}</span>
                  <span class="barra" aria-hidden="true">
                    <span style={{ width: `${(m.contas / maior) * 100}%` }} />
                  </span>
                  <span class="numero">{t('castelo.equipe.painel.novas', { count: m.contas })}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <form class="buscar-contas" role="search" onSubmit={buscar}>
        <label>
          {t('castelo.equipe.painel.buscar')}
          <input type="search" name="busca" maxLength={190} autoComplete="off" />
        </label>
        <button type="submit" class="botao">{t('castelo.equipe.painel.buscar_botao')}</button>
      </form>

      {lista && (
        <>
          <p class="dica">
            {busca ? t('castelo.equipe.painel.achadas', { count: lista.total, busca }) : t('castelo.equipe.painel.todas', { count: lista.total })}
          </p>
          <ul class="feedback-lista contas">
            {lista.contas.map((c) => (
              <li key={c.email} class="painel">
                <header>
                  <strong>{c.nome}</strong>
                  <a href={`mailto:${c.email}`}>{c.email}</a>
                </header>
                <dl>
                  <dt>{t('castelo.equipe.painel.apps')}</dt>
                  <dd>
                    {c.apps.length ? (
                      <ol class="apps-da-conta">
                        {c.apps.map((a) => (
                          <li key={a}>{t(`castelo.lugar.${a}.nome`)}</li>
                        ))}
                      </ol>
                    ) : (
                      t('castelo.equipe.painel.sem_apps')
                    )}
                  </dd>
                  <dt>{t('castelo.equipe.painel.armazenamento')}</dt>
                  <dd
                    title={t('castelo.equipe.painel.partes', {
                      documentos: tamanhoLegivel(c.partes.documentos),
                      escrita: tamanhoLegivel(c.partes.escrita),
                      nucleo: tamanhoLegivel(c.partes.nucleo),
                      perfil: tamanhoLegivel(c.partes.perfil),
                    })}
                  >
                    {tamanhoLegivel(c.armazenamento)}
                  </dd>
                </dl>
              </li>
            ))}
          </ul>
          {lista.paginas > 1 && (
            <nav class="acoes paginas" aria-label={t('castelo.equipe.painel.paginas')}>
              <button type="button" class="botao pequeno" disabled={lista.pagina <= 1} onClick={() => setPagina(lista.pagina - 1)}>
                {t('castelo.equipe.painel.anterior')}
              </button>
              <span>{t('castelo.equipe.painel.pagina', { pagina: lista.pagina, paginas: lista.paginas })}</span>
              <button type="button" class="botao pequeno" disabled={lista.pagina >= lista.paginas} onClick={() => setPagina(lista.pagina + 1)}>
                {t('castelo.equipe.painel.proxima')}
              </button>
            </nav>
          )}
        </>
      )}
    </main>
  );
}

// ---------------------------------------------------------------- painel: as visitas (P2)

interface LinhaDeVisitas {
  chave: string;
  visitantes: number;
  vistas: number;
}
interface PainelDeVisitas {
  de: string;
  ate: string;
  dias: { dia: string; visitantes: number; vistas: number; ativos: number }[];
  visitantes: number;
  vistas: number;
  paginas: LinhaDeVisitas[];
  origens: LinhaDeVisitas[];
  aparelhos: LinhaDeVisitas[];
  ativos: { dia: number; semana: number; mes: number };
}
type Periodo = '7' | '30' | '90' | '365' | 'outro';
const PERIODOS: readonly Periodo[] = ['7', '30', '90', '365', 'outro'];

const isoLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const diasAtras = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoLocal(d);
};
/** "2026-12-03" → "3 de dez. de 2026". */
const nomeDoDia = (dia: string) => new Date(`${dia}T12:00:00`).toLocaleDateString(lingua(), { day: 'numeric', month: 'short', year: 'numeric' });
const numero = (n: number) => new Intl.NumberFormat(lingua()).format(n);

/**
 * As visitas (`/equipe/painel`, acima das contas): visitantes e visualizações por dia, os usuários ativos, as páginas e
 * apps mais vistos, de onde vêm, celular × computador. Sem a equipe e os testes, a não ser que a chave os inclua.
 */
function Visitas({ t }: { t: T }) {
  const [periodo, setPeriodo] = useState<Periodo>('30');
  const [de, setDe] = useState(() => diasAtras(29));
  const [ate, setAte] = useState(() => diasAtras(0));
  const [equipe, setEquipe] = useState(false);
  const [naoContar, setNaoContar] = useState(naoContarEsteNavegador);
  const [dados, setDados] = useState<PainelDeVisitas | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    const [a, b] = periodo === 'outro' ? [de, ate] : [diasAtras(Number(periodo) - 1), diasAtras(0)];
    if (!a || !b || a > b) {
      setErro(t('castelo.equipe.visitas.datas_erradas'));
      return;
    }
    setErro('');
    const q = new URLSearchParams({ de: a, ate: b });
    if (equipe) q.set('equipe', '1');
    void ponte.pedir<PainelDeVisitas>('GET', `equipe/visitas?${q}`).then((r) => {
      if (r.ok) setDados(r);
      else setErro(r.erro === 'dados' ? t('castelo.equipe.visitas.datas_erradas') : textoDoErro(t, r.erro));
    });
  }, [periodo, de, ate, equipe]);

  const trocarNaoContar = () => {
    marcarNaoContar(!naoContar);
    setNaoContar(!naoContar);
  };
  const maior = Math.max(1, ...(dados?.dias ?? []).map((d) => d.vistas));
  const todosAparelhos = Math.max(1, (dados?.aparelhos ?? []).reduce((s, a) => s + a.vistas, 0));

  return (
    <section class="painel visitas" aria-labelledby="painel-visitas">
      <h2 id="painel-visitas">{t('castelo.equipe.visitas.titulo')}</h2>
      <p class="dica">{t('castelo.equipe.visitas.explicacao')}</p>

      <div class="filtros">
        <label>
          {t('castelo.equipe.visitas.periodo')}
          <select value={periodo} onChange={(e) => setPeriodo(e.currentTarget.value as Periodo)}>
            {PERIODOS.map((p) => (
              <option key={p} value={p}>
                {t(`castelo.equipe.visitas.periodo.${p}`)}
              </option>
            ))}
          </select>
        </label>
        {periodo === 'outro' && (
          <>
            <label>
              {t('castelo.equipe.visitas.de')}
              <input type="date" value={de} max={diasAtras(0)} onChange={(e) => setDe(e.currentTarget.value)} />
            </label>
            <label>
              {t('castelo.equipe.visitas.ate')}
              <input type="date" value={ate} max={diasAtras(0)} onChange={(e) => setAte(e.currentTarget.value)} />
            </label>
          </>
        )}
        <label class="marcar">
          <input type="checkbox" checked={equipe} onChange={(e) => setEquipe(e.currentTarget.checked)} />
          {t('castelo.equipe.visitas.incluir')}
        </label>
      </div>
      <div class="nao-contar">
        <button type="button" class="botao pequeno" aria-pressed={naoContar} onClick={trocarNaoContar}>
          {t('castelo.equipe.visitas.nao_contar')}
        </button>
        <small>{t(naoContar ? 'castelo.equipe.visitas.nao_contar_ligado' : 'castelo.equipe.visitas.nao_contar_dica')}</small>
      </div>
      {erro && <p class="erro">{erro}</p>}

      {dados && (
        <>
          <ul class="numeros">
            <li>
              <strong>{numero(dados.visitantes)}</strong>
              <span>{t('castelo.equipe.visitas.visitantes', { count: dados.visitantes })}</span>
            </li>
            <li>
              <strong>{numero(dados.vistas)}</strong>
              <span>{t('castelo.equipe.visitas.vistas', { count: dados.vistas })}</span>
            </li>
            <li>
              <strong>
                {numero(dados.ativos.dia)} · {numero(dados.ativos.semana)} · {numero(dados.ativos.mes)}
              </strong>
              <span>{t('castelo.equipe.visitas.ativos')}</span>
            </li>
          </ul>

          <h3>{t('castelo.equipe.visitas.por_dia')}</h3>
          <div
            class="grafico-dias"
            role="img"
            aria-label={t('castelo.equipe.visitas.grafico', {
              de: nomeDoDia(dados.de),
              ate: nomeDoDia(dados.ate),
              visitantes: numero(dados.visitantes),
              vistas: numero(dados.vistas),
            })}
          >
            {dados.dias.map((d) => (
              <span
                key={d.dia}
                class="dia"
                title={t('castelo.equipe.visitas.dia', { dia: nomeDoDia(d.dia), visitantes: numero(d.visitantes), vistas: numero(d.vistas), ativos: numero(d.ativos) })}
              >
                <span class="vistas" style={{ height: `${(d.vistas / maior) * 100}%` }} />
                <span class="visitantes" style={{ height: `${(d.visitantes / maior) * 100}%` }} />
              </span>
            ))}
          </div>
          <div class="eixo" aria-hidden="true">
            <span>{nomeDoDia(dados.de)}</span>
            <span>{nomeDoDia(dados.ate)}</span>
          </div>
          <p class="legenda" aria-hidden="true">
            <span class="amostra visitantes" /> {t('castelo.equipe.visitas.col.visitantes')} <span class="amostra vistas" /> {t('castelo.equipe.visitas.col.vistas')}
          </p>

          <div class="tabelas">
            <TabelaDeVisitas t={t} titulo={t('castelo.equipe.visitas.paginas')} coluna={t('castelo.equipe.visitas.col.pagina')} linhas={dados.paginas}
              nome={(c) => (c === '/' ? t('castelo.equipe.visitas.inicio') : c)} />
            <TabelaDeVisitas t={t} titulo={t('castelo.equipe.visitas.origens')} coluna={t('castelo.equipe.visitas.col.origem')} linhas={dados.origens}
              nome={(c) => (c === '' ? t('castelo.equipe.visitas.direto') : c)} />
            <TabelaDeVisitas t={t} titulo={t('castelo.equipe.visitas.aparelhos')} coluna={t('castelo.equipe.visitas.col.aparelho')} linhas={dados.aparelhos}
              nome={(c, l) => `${t(`castelo.equipe.visitas.aparelho.${c}`)} (${Math.round((l.vistas / todosAparelhos) * 100)}%)`} />
          </div>
        </>
      )}
    </section>
  );
}

function TabelaDeVisitas({ t, titulo, coluna, linhas, nome }: { t: T; titulo: string; coluna: string; linhas: LinhaDeVisitas[]; nome: (chave: string, l: LinhaDeVisitas) => string }) {
  return (
    <section>
      <h3>{titulo}</h3>
      {linhas.length === 0 ? (
        <p>{t('castelo.equipe.visitas.nada')}</p>
      ) : (
        <table class="tabela-visitas">
          <thead>
            <tr>
              <th scope="col">{coluna}</th>
              <th scope="col" class="n">{t('castelo.equipe.visitas.col.visitantes')}</th>
              <th scope="col" class="n">{t('castelo.equipe.visitas.col.vistas')}</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.chave}>
                <th scope="row">{nome(l.chave, l)}</th>
                <td class="n">{numero(l.visitantes)}</td>
                <td class="n">{numero(l.vistas)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
