// SPDX-License-Identifier: MPL-2.0

/**
 * A área da equipe do Ekfrase (`ekfrase.com/equipe`): só quem cuida do site vê. Três abas:
 * o feedback recebido (feedback.tsx), os pedidos de cadastro de escola (aprovar ou recusar, com
 * e-mail para quem pediu: DEC-P059) e as escolas do site (arquivar ou trazer de volta).
 */
import { ponte, useConta, type T } from '@ekfrase/interface';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';

export type AbaEquipe = 'feedback' | 'pedidos' | 'escolas';
const ABAS: readonly AbaEquipe[] = ['feedback', 'pedidos', 'escolas'];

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
