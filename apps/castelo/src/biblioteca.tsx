// SPDX-License-Identifier: MPL-2.0

/**
 * A Biblioteca no modo jogo (DEC-P049): a conversa com a bibliotecária (busca no acervo), a de cada
 * estante (os livros de uma classe da CDD, por gênero) e o painel do INVENTÁRIO (a bolsa no topo). Tudo
 * tem o paralelo no app da Biblioteca (`/biblioteca/`): Ler e Ficha abrem lá; Pegar põe o livro no
 * inventário (pede conta Ekfrase).
 */
import { FormConta, acervo, ponte, useConta, type Livro } from '@ekfrase/interface';
import type { Tradutor } from '@ekfrase/nucleo';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

type T = Tradutor['t'];

/** O nome de um código da CDD (classe ou subdivisão), para a busca. */
const nomeCdd = (t: T, c: string) => t(`biblioteca.cdd.${c}`);

const nomeGenero = (t: T, g: string) => {
  const k = `biblioteca.genero.${g}`;
  const v = t(k);
  return v === k ? g : v;
};

function useCatalogo(): Livro[] | null {
  const [l, setL] = useState<Livro[] | null>(null);
  useEffect(() => void acervo.carregarCatalogo().then(setL), []);
  return l;
}

/** Os livros do inventário (ids). Sem conta: null. */
export function useMeusLivros(): Set<string> | null {
  const { conta } = useConta();
  const [ids, setIds] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!conta) {
      setIds(null);
      return;
    }
    const ler = () => void ponte.listarInventario().then((r) => r.ok && setIds(new Set(r.itens.filter((i) => i.secao === 'livros').map((i) => i.item))));
    ler();
    return ponte.aoMudarInventario(ler);
  }, [conta?.id]);
  return ids;
}

function CapaMini({ livro }: { livro: Livro }) {
  const tela = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const d = () => tela.current && acervo.desenharCapa(tela.current, livro, 44);
    d();
    void document.fonts?.ready.then(d);
  }, [livro.id]);
  return <canvas ref={tela} class="capa-mini" aria-hidden="true" />;
}

/** Um livro na conversa: capa, título, autor e as ações (Ler, Pegar, Ficha). */
function LinhaLivro({ livro, t, meus, pedirConta }: { livro: Livro; t: T; meus: Set<string> | null; pedirConta: (l: Livro) => void }) {
  const [ocupado, setOcupado] = useState(false);
  const tem = Boolean(meus?.has(livro.id));
  return (
    <li class="livro-linha">
      <CapaMini livro={livro} />
      <div>
        <strong>{livro.titulo}</strong>
        <small>
          {livro.autor} · {t('biblioteca.cdd', { numero: livro.cdd })}
        </small>
        <div class="acoes">
          <a class="botao pequeno principal" href={`/biblioteca/app/ler/${livro.id}`}>
            {t(tem ? 'biblioteca.continuar' : 'castelo.biblioteca.ler')}
          </a>
          {tem ? (
            <span class="pego">{t('castelo.biblioteca.pego')}</span>
          ) : (
            <button
              type="button"
              class="botao pequeno"
              disabled={ocupado}
              onClick={async () => {
                if (!meus) return pedirConta(livro);
                setOcupado(true);
                await ponte.porNoInventario('livros', livro.id);
                setOcupado(false);
              }}
            >
              {t('castelo.biblioteca.pegar')}
            </button>
          )}
          <a class="botao pequeno" href={`/biblioteca/app/livro/${livro.id}`}>
            {t('castelo.biblioteca.ficha')}
          </a>
        </div>
      </div>
    </li>
  );
}

/**
 * A bibliotecária (sem `classe`: a busca em todo o acervo) ou uma estante (`classe`: os livros de uma
 * classe da CDD, separados por gênero).
 */
export function ConversaBiblioteca({ t, idioma, classe, fechar }: { t: T; idioma: string; classe?: string | undefined; fechar: () => void }) {
  const livros = useCatalogo();
  const meus = useMeusLivros();
  const [termo, setTermo] = useState('');
  const [pedindo, setPedindo] = useState<Livro | null>(null);
  const achados = useMemo(() => {
    const todos = acervo.buscar(livros ?? [], termo, (g) => nomeGenero(t, g), (c) => nomeCdd(t, c));
    return classe ? todos.filter((l) => acervo.classeDe(l.cdd) === classe) : todos;
  }, [livros, termo, classe]);
  // cada livro fica na prateleira do seu primeiro gênero
  const generos = useMemo(() => [...new Set(achados.map((l) => l.generos[0] ?? ''))].sort((a, b) => nomeGenero(t, a).localeCompare(nomeGenero(t, b))), [achados]);

  if (pedindo)
    return (
      <>
        <h2 id="dialogo-titulo">{t('castelo.biblioteca.pegar')}</h2>
        <p>{t('castelo.biblioteca.pegar.conta', { titulo: pedindo.titulo })}</p>
        <FormConta
          t={t}
          app="biblioteca"
          idioma={idioma}
          podeCriar
          aoEntrar={() => {
            void ponte.porNoInventario('livros', pedindo.id);
            setPedindo(null);
          }}
        />
        <div class="acoes">
          <button type="button" class="botao" onClick={() => setPedindo(null)}>
            {t('castelo.voltar_conversa')}
          </button>
        </div>
      </>
    );

  const linha = (l: Livro) => <LinhaLivro key={l.id} livro={l} t={t} meus={meus} pedirConta={setPedindo} />;
  return (
    <>
      <h2 id="dialogo-titulo">{classe ? t('castelo.biblioteca.estante', { classe, nome: t(`biblioteca.cdd.${classe}`) }) : t('castelo.biblioteca.bibliotecaria')}</h2>
      {!classe && <p>{t('castelo.biblioteca.ola')}</p>}
      {!classe && (
        <form class="busca-livro" role="search" onSubmit={(e) => e.preventDefault()}>
          <label for="busca-livro" class="so-leitor">
            {t('biblioteca.buscar')}
          </label>
          <input id="busca-livro" type="search" value={termo} placeholder={t('biblioteca.buscar.exemplo')} autoFocus onInput={(e) => setTermo(e.currentTarget.value)} />
        </form>
      )}
      <div class="livros-conversa">
        {livros === null ? (
          <p class="dica">{t('nucleo.carregando')}</p>
        ) : achados.length === 0 ? (
          <p class="dica">{t(classe ? 'castelo.biblioteca.estante.vazia' : 'biblioteca.nada')}</p>
        ) : classe ? (
          generos.map((g) => (
            <section key={g}>
              <h3>{nomeGenero(t, g)}</h3>
              <ul>{achados.filter((l) => (l.generos[0] ?? '') === g).map(linha)}</ul>
            </section>
          ))
        ) : (
          <ul>{achados.map(linha)}</ul>
        )}
      </div>
      <div class="acoes">
        <a class="botao" href="/biblioteca/">
          {t('castelo.biblioteca.abrir')}
        </a>
        <button type="button" class="botao" onClick={fechar}>
          {t('castelo.fechar')}
        </button>
      </div>
    </>
  );
}

/** O inventário (a bolsa): por seções; a primeira é Livros. */
export function PainelInventario({ t, idioma, fechar }: { t: T; idioma: string; fechar: () => void }) {
  const { conta, carregando } = useConta();
  const livros = useCatalogo();
  const meus = useMeusLivros();
  const lista = (livros ?? []).filter((l) => meus?.has(l.id));
  return (
    <section class="inventario painel" role="dialog" aria-labelledby="inventario-titulo">
      <h2 id="inventario-titulo">{t('nucleo.inventario.titulo')}</h2>
      {carregando ? (
        <p class="dica">{t('nucleo.carregando')}</p>
      ) : !conta ? (
        <>
          <p>{t('castelo.inventario.sem_conta')}</p>
          <FormConta t={t} app="ekfrase" idioma={idioma} podeCriar aoEntrar={() => undefined} />
        </>
      ) : (
        <>
          <h3>{t('castelo.inventario.livros')}</h3>
          {lista.length === 0 ? (
            <p class="dica">{t('castelo.inventario.vazio')}</p>
          ) : (
            <ul class="livros-conversa">
              {lista.map((l) => (
                <li key={l.id} class="livro-linha">
                  <CapaMini livro={l} />
                  <div>
                    <strong>{l.titulo}</strong>
                    <small>{l.autor}</small>
                    <div class="acoes">
                      <a class="botao pequeno principal" href={`/biblioteca/app/ler/${l.id}`}>
                        {t('biblioteca.continuar')}
                      </a>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <a class="link-abaixo" href="/conta/inventario">
            {t('castelo.inventario.tudo')}
          </a>
        </>
      )}
      <div class="acoes">
        <button type="button" class="botao" onClick={fechar}>
          {t('castelo.fechar')}
        </button>
      </div>
    </section>
  );
}
