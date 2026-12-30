// SPDX-License-Identifier: MPL-2.0

/**
 * AS NOTAS NO WRITER (X7-3; `docs/notas/PLANO.md` §4 e §10): a tela `/writer/app/notas[/<id>|/lixeira]` com a
 * `TelaDasNotas` do pacote (`@ekfrase/notas/tela`), o mesmo caderno do app `ekfrase.com/notas/`
 * (`@ekfrase/notas/navegador`): com a conta, as notas da pessoa; sem conta, as notas sem conta deste aparelho (no site, as
 * mesmas do Notas neste navegador). Na casca do computador e no Writer OS, os documentos moram no SQLite cifrado da pasta
 * (o `ArmazemPelaPonte`) e a identidade sem conta no cofre, no lugar do IndexedDB e do `localStorage`.
 *
 * Carrega sob demanda (como a folha): o Yjs e o CodeMirror das notas só chegam quando a pessoa abre as notas.
 * "Virar ideia" vai pelo Correio (`correio.ts`) ao Writer, dono das ideias; a ideia guarda `de_nota`.
 */
import { lerNotasDoEkfr, tituloDe, type NotasNoNucleo } from '@ekfrase/notas';
import type { AppOferecido } from '@ekfrase/interface/troca-por-midia.ts';
import { levarParaAConta, ligarDaConta, ligarSemConta, temNotasSemConta, type NotasLigadas, type OpcoesDoNavegador } from '@ekfrase/notas/navegador';
import { TelaDasNotas, caminhoDaVista, vistaDoCaminho, type AcoesDaNota, type Vista } from '@ekfrase/notas/tela';
import { ChavesNesteAparelho, chaves, noApp } from '@ekfrase/interface';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useComandos } from './comandos.ts';
import { cofreDaCasca, docsDaCasca } from './computador/casca.ts';
import { correioDoWriter, pedirIdeia, usarEscrita } from './correio.ts';
import { useSessao, type Sessao } from './estado.ts';
import { aoNotaNova } from './pedidos.ts';
import { ir } from './rotas.ts';
import { t, tr } from './textos.ts';
import { avisar } from './ui.tsx';

// ---------- o caderno (um por sessão do Writer) ----------

/** Na casca: os documentos no SQLite cifrado da pasta e a identidade sem conta no cofre (o `localStorage` dela não é cifrado). */
function opcoesDaCasca(): OpcoesDoNavegador {
  if (!docsDaCasca || !cofreDaCasca) return {};
  return { abrirArmazem: docsDaCasca.abrir, apagarArmazem: docsDaCasca.apagar, guarda: cofreDaCasca };
}

interface Caderno {
  readonly chave: string;
  pronto: Promise<NotasLigadas | null>;
  /** Quantas notas sem conta foram levadas à conta ao abrir (o aviso). */
  levadas: number;
}

let caderno: Caderno | null = null;
/** Um caderno por vez: o de antes fecha antes do próximo abrir (a trava de líder é por pessoa). */
let fila: Promise<unknown> = Promise.resolve();

/** O caderno da sessão de agora (abre na primeira vez; troca quando a conta muda). */
function cadernoDe(s: Sessao): Caderno {
  const chave = s.conta ? `conta:${s.conta.id}` : 'sem-conta';
  if (caderno?.chave === chave) return caderno;
  fecharNotas();
  const c: Caderno = { chave, levadas: 0, pronto: Promise.resolve(null) };
  const o = opcoesDaCasca();
  c.pronto = fila.then(async () => {
    try {
      let l = s.conta ? await ligarDaConta(o) : null;
      if (l && temNotasSemConta(o)) c.levadas = await levarParaAConta(l.notas, o).catch(() => 0);
      if (!l) l = await ligarSemConta(o);
      return l;
    } catch {
      return null;
    }
  });
  fila = c.pronto;
  caderno = c;
  return c;
}

/** O caderno, para a sincronia por uma mídia (M1): abre se ainda não abriu. */
export async function notasNaTroca(s: Sessao): ReturnType<AppOferecido['abrir']> {
  const troca = (await cadernoDe(s).pronto)?.troca;
  return troca ? { troca, soltar: async () => undefined } : null;
}

/** Fecha o caderno aberto (a sessão do Writer acabou: saiu da conta, trocou de pasta). */
export function fecharNotas(): void {
  const antes = caderno;
  caderno = null;
  if (antes) fila = fila.then(() => antes.pronto.then((l) => l?.notas.fechar()).catch(() => undefined));
}

function useCaderno(): { ligado: NotasLigadas | null; falhou: boolean; levadas: number } {
  const s = useSessao();
  const [estado, setEstado] = useState<{ ligado: NotasLigadas | null; falhou: boolean; levadas: number }>({ ligado: null, falhou: false, levadas: 0 });
  // as chaves deste aparelho mudaram (abriram, chegaram gerações novas, o aparelho saiu): o caderno abre de novo (FB-0066/0070)
  const [vez, setVez] = useState(0);
  const vezAberta = useRef(0);
  const ligado = estado.ligado;
  useEffect(() => {
    if (!s.conta || !ligado) return;
    const geracoes = chaves.geracoesDesteAparelho().size;
    return chaves.aoMudarChaves(() => {
      const ap = chaves.aparelhoParaDocumentos();
      const ligar = ligado.onde === 'sem-conta' ? ap !== null : ap === null || chaves.geracoesDesteAparelho().size !== geracoes;
      if (ligar) setVez((n) => n + 1);
    });
  }, [s.conta?.id, ligado]);
  useEffect(() => {
    let vivo = true;
    if (vezAberta.current !== vez) {
      vezAberta.current = vez;
      fecharNotas();
    }
    const c = cadernoDe(s);
    setEstado({ ligado: null, falhou: false, levadas: 0 });
    void c.pronto.then((l) => vivo && setEstado({ ligado: l, falhou: l === null, levadas: c.levadas }));
    return () => {
      vivo = false;
    };
  }, [s.dono, vez]);
  return estado;
}

// ---------- a tela ----------

const linkDaIdeia = (ideia: string): string => `${noApp('writer', 'ideias')}?ideia=${encodeURIComponent(ideia)}`;

const irNaVista = (v: Vista, trocar = false): void => {
  const id = caminhoDaVista(v);
  ir({ tela: 'notas', ...(id ? { id } : {}) }, { substituir: trocar });
};

export function Notas({ id }: { id?: string }) {
  const s = useSessao();
  const { ligado, falhou, levadas } = useCaderno();
  const [nova, setNova] = useState(0);
  const [acoes, setAcoes] = useState<AcoesDaNota | null>(null);

  // as ideias criadas pelo Correio entram na sessão de agora
  useEffect(() => {
    correioDoWriter();
    usarEscrita(s.escrita);
    return () => usarEscrita(null);
  }, [s.escrita]);

  // o Alt+N e o "Nota nova" da paleta (de qualquer tela; esta cria na hora)
  useEffect(() => aoNotaNova(() => setNova((n) => n + 1)), []);

  useComandos(() => (acoes?.virarIdeia ? [{ id: 'virar-ideia', rotulo: t('notas.ideia.virar'), fazer: acoes.virarIdeia }] : []));

  // com a conta e sem as chaves aqui, o aviso diz o que fazer e abre ali mesmo (FB-0066)
  const aviso =
    s.conta && ligado?.onde === 'sem-conta' ? (
      <div class="nt-aviso" role="note">
        <ChavesNesteAparelho t={t} idioma={tr.idioma()} />
      </div>
    ) : ligado && ligado.onde !== 'nuvem' ? (
      <p class="nt-aviso" role="note">
        {t(ligado.onde === 'aparelho' ? 'notas.aviso.aparelho' : 'writer.notas.aviso.sem-conta')}
      </p>
    ) : null;

  return (
    <div class="tela-notas" data-teste="tela-notas">
      {levadas > 0 && (
        <p class="nt-aviso nt-aviso-ok" role="status">
          {t('notas.aviso.levadas', { count: levadas })}
        </p>
      )}
      {ligado ? (
        <TelaDasNotas
          t={t}
          idioma={tr.idioma()}
          notas={ligado.notas}
          vista={vistaDoCaminho(id ?? '')}
          ir={irNaVista}
          aviso={aviso}
          nova={nova}
          virarIdeia={pedirIdeia}
          linkDaIdeia={linkDaIdeia}
          aoNota={setAcoes}
        />
      ) : falhou ? (
        <p class="ekf-erro" role="alert">
          {t('notas.erro.ligar')}
        </p>
      ) : (
        <p class="nt-abrindo" role="status" aria-busy="true">
          {t('notas.abrindo')}
        </p>
      )}
    </div>
  );
}

// ---------- abrir um .ekfr de notas ----------

/** As notas de um `.ekfr` (o Writer abre o tipo `notas`): mostra quais são e oferece "levar para as minhas notas". */
export function AbrirNotas({ bytes, nome, fechar }: { bytes: Uint8Array; nome: string; fechar?: () => void }) {
  const s = useSessao();
  const [lidas] = useState(() => lerNotasDoEkfr(bytes));
  const [levando, setLevando] = useState(false);
  const levar = async () => {
    setLevando(true);
    let notas: NotasNoNucleo | null = null;
    try {
      notas = (await cadernoDe(s).pronto)?.notas ?? null;
      const n = notas ? await notas.importar(bytes) : null;
      if (n === null) throw new Error('importar');
      avisar(t('writer.notas.levadas', { count: n }));
      fechar?.();
      ir({ tela: 'notas' });
    } catch {
      avisar(t('writer.notas.erro-levar'), 'erro');
      setLevando(false);
    }
  };
  if (!lidas) return <p class="resultado-importar" role="alert">{t('writer.notas.arquivo-ruim', { nome })}</p>;
  return (
    <div class="abrir-notas" data-teste="abrir-notas">
      <p>{t('writer.notas.no-arquivo', { count: lidas.notas.length, nome })}</p>
      <ul class="abrir-notas-lista">
        {lidas.notas.slice(0, 50).map((n, i) => (
          <li key={i}>{tituloDe(n.texto) || t('notas.sem-titulo')}</li>
        ))}
        {lidas.notas.length > 50 && <li>{t('writer.notas.e-mais', { count: lidas.notas.length - 50 })}</li>}
      </ul>
      <div class="acoes-linha">
        {fechar && (
          <button type="button" class="botao" onClick={fechar} data-teste="abrir-notas-nao">
            {t('writer.fechar')}
          </button>
        )}
        <button type="button" class="botao principal" disabled={levando || !lidas.notas.length} aria-busy={levando} onClick={() => void levar()} data-foco-inicial data-teste="abrir-notas-levar">
          {t('writer.notas.levar')}
        </button>
      </div>
    </div>
  );
}
