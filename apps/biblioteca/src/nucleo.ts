// SPDX-License-Identifier: MPL-2.0

/**
 * A ligação do leitor da Biblioteca ao núcleo no navegador (`apps/biblioteca/src/nucleo.ts`, X10):
 * - quando a conta está aberta e o cofre desbloqueado, abre o documento `leitura` do livro no IndexedDB da pessoa;
 * - se a ponte diz `grava` (ou este navegador já gravou antes), liga a `TransportePonte`; senão, guarda só no aparelho;
 * - se o documento ainda não foi marcado como migrado, traz silenciosamente onde parou e as anotações de `inventario/item`,
 *   e, com o documento na nuvem, deixa ali a marca `{ migrado, antes }` (RA-5/S2): com ela, nenhum aparelho migra de novo.
 *
 * Uma `BibliotecaNoNucleo` por pessoa (RA-5/M2): os livros que a tela abre passam todos por ela (um sincronizador e um
 * líder entre as abas), e ela fecha quando a tela solta o último livro.
 */
import { ponte } from '@ekfrase/interface';
import { chavesDaConta, contaGrava, CURSOR as CURSOR_VELHO, guardaDoNavegador, lembrancaEm, lembrarQueGrava, ligarNucleoNoNavegador, type ChavesAbertas } from '@ekfrase/interface/nucleo-no-navegador.ts';
import { paraATroca, type AppDaTroca, type AppOferecido } from '@ekfrase/interface/troca-por-midia.ts';
import { juntarNumApp } from '@ekfrase/transporte';
import { registrarDiagnostico } from './diagnostico.ts';
import { BibliotecaNoNucleo, migrarComMarca, type ItemDaPonte, type LeituraNoNucleo } from './leitura.ts';

export type Onde = 'nuvem' | 'aparelho';

export interface LeituraLigada {
  readonly leitura: LeituraNoNucleo;
  readonly onde: Onde;
}

const GRAVOU = 'ekfrase.biblioteca.grava.';
/**
 * O cursor do espaço `biblioteca` na ponte. Com um sincronizador por livro (antes do RA-5/M2), o cursor passava por cima
 * dos envelopes dos outros livros, que eram jogados fora; a chave nova faz cada aparelho ler o espaço uma vez desde o
 * começo, com o sincronizador único, e a velha sai.
 */
const CURSOR = 'ekfrase.biblioteca.cursor.';

interface BibliotecaAberta {
  readonly biblioteca: BibliotecaNoNucleo;
  readonly onde: Onde;
}

/** A biblioteca da pessoa neste navegador (uma só; a de outra pessoa fecha quando a conta muda). */
let atual: { readonly pessoa: string; readonly aberta: Promise<BibliotecaAberta | null> } | null = null;

/** Os livros do inventário (para a troca do espaço), lidos de novo no máximo a cada minuto. */
function livrosDoInventario(): () => readonly string[] {
  let livros: readonly string[] = [];
  let visto = 0;
  return () => {
    if (Date.now() - visto > 60_000) {
      visto = Date.now();
      void ponte
        .listarInventario()
        .then((r) => {
          if (r.ok) livros = r.itens.filter((i) => i.secao === 'livros').map((i) => i.item);
        })
        .catch(() => undefined);
    }
    return livros;
  };
}

async function abrirBiblioteca(abertas: ChavesAbertas, fecharSemLivros = true): Promise<BibliotecaAberta & { readonly troca: AppDaTroca }> {
  const { ap } = abertas;
  const { grava } = await contaGrava(GRAVOU, ap.pessoa);
  const nav = await ligarNucleoNoNavegador(abertas, { grava, lembranca: lembrancaEm(guardaDoNavegador, CURSOR) });
  const biblioteca = await BibliotecaNoNucleo.abrir({ ...nav.dependencias, livros: livrosDoInventario() }, { fecharSemLivros });
  nav.aoAprender(() => {
    void biblioteca.porteiroMudou();
    void biblioteca.sincronizarAgora().catch(() => undefined);
  });
  if (grava) lembrarQueGrava(GRAVOU, ap.pessoa);
  // o cursor de antes do RA-5/M2 sai (a chave nova lê o espaço uma vez desde o começo)
  guardaDoNavegador.gravar(`${CURSOR_VELHO}ekfrase.docs.cursor:${ap.identidade.endereco}:${biblioteca.espaco.nome}`, null);
  return { biblioteca, onde: grava ? 'nuvem' : 'aparelho', troca: paraATroca(biblioteca, nav) };
}

/**
 * A Biblioteca inteira para a sincronia por uma mídia (M1): a leitura de todos os livros e o grimório, num arquivo só. As telas só
 * abrem um dos dois por vez, então a troca abre os seus na hora, como outra aba faria, e fecha no fim.
 */
export const bibliotecaNaTroca: AppOferecido = {
  app: 'biblioteca',
  abrir: async () => {
    const abertas = await chavesDaConta();
    if (!abertas) return null;
    const leitura = await abrirBiblioteca(abertas, false);
    const { ligarSombrasNoNavegador } = await import('./grimorio/sombras-nucleo.ts');
    const s = await ligarSombrasNoNavegador().catch(() => null);
    const soltar = async () => {
      await Promise.allSettled([leitura.biblioteca.fechar(), s?.sombras.fechar()]);
    };
    if (!s?.troca) {
      await soltar();
      return null;
    }
    const partes = [leitura.troca, s.troca] as const;
    return {
      troca: {
        ...juntarNumApp(partes),
        conhecer: (a) => partes.forEach((p) => p.conhecer(a)),
        temNuvem: () => partes.every((p) => p.temNuvem()),
        trocarDeNovo: () => partes.forEach((p) => p.trocarDeNovo()),
      },
      soltar,
    };
  },
};

/** A biblioteca aberta da pessoa (abre se preciso; a que fechou ao soltar o último livro abre de novo). */
async function bibliotecaDe(abertas: ChavesAbertas): Promise<BibliotecaAberta | null> {
  const { ap } = abertas;
  const antes = atual;
  if (antes && antes.pessoa === ap.pessoa) {
    const b = await antes.aberta;
    if (b && !b.biblioteca.fechado) return b;
    // outra chamada já abriu a nova enquanto esta esperava
    if (atual !== antes) return bibliotecaDe(abertas);
  } else if (antes) {
    void antes.aberta.then((b) => b?.biblioteca.fechar());
  }
  const nova = { pessoa: ap.pessoa, aberta: abrirBiblioteca(abertas).catch(() => null) };
  atual = nova;
  const b = await nova.aberta;
  if (!b && atual === nova) atual = null;
  return b;
}

/**
 * Liga a leitura cifrada de um livro no núcleo, com migração silenciosa da ponte; `null` se não houver chaves abertas.
 * `item` devolve o `inventario/item` lido (`lerItemDaPonte`) ou `undefined` quando a ponte não respondeu: aí nada é
 * migrado nem marcado (RA-5/S3). Com a marca da migração no item, nada migra (RA-5/S2).
 */
export async function ligarLeituraNoNavegador(livroId: string, item: () => Promise<ItemDaPonte | undefined>): Promise<LeituraLigada | null> {
  try {
    const abertas = await chavesDaConta();
    if (!abertas) return null;
    let leitura: LeituraNoNucleo | null = null;
    let onde: Onde = 'aparelho';
    // a biblioteca pode fechar entre achá-la e abrir o livro (a tela soltou o último livro): então abre de novo
    for (let vez = 0; vez < 3 && !leitura; vez++) {
      const b = await bibliotecaDe(abertas);
      if (!b) return null;
      try {
        leitura = await b.biblioteca.livro(livroId);
        onde = b.onde;
      } catch (x) {
        if (!b.biblioteca.fechado) throw x;
      }
    }
    if (!leitura) return null;

    await migrarNoNavegador(leitura, await item().catch(() => undefined));
    return { leitura, onde };
  } catch {
    return null;
  }
}

/**
 * A migração do livro com a marca na ponte (RA-5/S2); a marca, que espera o documento chegar à nuvem, corre à parte. O
 * `Leitor` chama de novo quando a ponte volta a responder com o livro aberto (RA-5/S3).
 */
export async function migrarNoNavegador(leitura: LeituraNoNucleo, item: ItemDaPonte | undefined): Promise<boolean> {
  const r = await migrarComMarca(leitura, item, {
    gravarMarca: async (m) => (await ponte.gravarDadosDoItem('livros', leitura.livroId, m)).ok,
  }).catch(() => null);
  void r?.marca.catch(() => false);
  // a migração que não se confirmou lida de volta do armazém fica sem a marca, e o feedback leva a linha (RA-5/B4)
  if (r && !r.conferido) registrarDiagnostico('leitura.migrar', 'nao-conferido');
  return r?.migrou ?? false;
}
