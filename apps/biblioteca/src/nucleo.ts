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
import { conferirCertificado } from '@ekfrase/identidade';
import { chaves, ponte } from '@ekfrase/interface';
import { ArmazemIndexedDB, canalDoNavegador, Lider, nomeDasAbas, PorteiroSimples, type Porteiro } from '@ekfrase/sincronia';
import { RESUMO_VAZIO, resumoDoServidor, TransportePonte, type Espaco, type Lembranca, type PedirAPonte, type Resumo } from '@ekfrase/transporte';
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
const CURSOR_VELHO = 'ekfrase.docs.cursor.';

function ler(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}

function gravar(chave: string, valor: string | null): void {
  try {
    if (valor === null) localStorage.removeItem(chave);
    else localStorage.setItem(chave, valor);
  } catch {
    // sem armazenamento: segue sem lembrar
  }
}

const lembranca: Lembranca = { ler: (c) => ler(CURSOR + c), gravar: (c, v) => gravar(CURSOR + c, v) };

function enderecoDoCertificado(c: unknown): string {
  const x = conferirCertificado(c);
  return x.ok ? x.aparelho : '';
}

type Fronteira = Parameters<typeof resumoDoServidor>[0];

/** O que a nuvem tem do espaço (`docs/fronteira`, em páginas); o espaço que ainda não existe lá = vazio; sem resposta = `null`. */
async function nuvemDaPonte(espaco: Espaco): Promise<Resumo | null> {
  const q = encodeURIComponent(espaco.nome);
  const docs: Array<Fronteira['docs'][number]> = [];
  let depois = '';
  for (let pagina = 0; pagina < 1000; pagina++) {
    const r = await (ponte.pedir as PedirAPonte)('GET', `docs/fronteira?espaco=${q}${depois ? `&depois=${encodeURIComponent(depois)}` : ''}`).catch(() => null);
    if (!r) return null;
    if (!r.ok) return r.erro === 'espaco' ? RESUMO_VAZIO : null;
    if (Array.isArray(r['docs'])) docs.push(...(r['docs'] as Array<Fronteira['docs'][number]>));
    const proximo = typeof r['depois'] === 'string' ? r['depois'] : '';
    if (r['mais'] !== true || !proximo || proximo <= depois) break;
    depois = proximo;
  }
  return resumoDoServidor({ docs, pedaco: 0, envelopes_por_pedido: 0, bytes_por_pedido: 0 });
}

type AparelhoDosDocumentos = NonNullable<ReturnType<typeof chaves.aparelhoParaDocumentos>>;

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

async function abrirBiblioteca(ap: AparelhoDosDocumentos): Promise<BibliotecaAberta | null> {
  let grava = ler(GRAVOU + ap.pessoa) !== null;
  if (!grava) {
    const r = await ponte.pedir<{ grava?: boolean }>('GET', 'docs/espacos');
    grava = r.ok && r.grava === true;
  }
  const armazem = await ArmazemIndexedDB.abrir(ap.pessoa);
  const simples = new PorteiroSimples();
  simples.apresentar(ap.certificado);
  const conta = await chaves.aparelhosDaConta(ap.pessoa);
  for (const c of conta.certificados) simples.apresentar(c);
  for (const r of conta.revogacoes) simples.revogar(r);
  simples.definirPapel(ap.pessoa, 'dono');

  let biblioteca: BibliotecaNoNucleo | null = null;
  let ultimaVez = 0;
  const aprender = async () => {
    if (Date.now() - ultimaVez < 10_000) return;
    ultimaVez = Date.now();
    const novo = await chaves.aparelhosDaConta(ap.pessoa);
    let aprendeu = false;
    for (const c of novo.certificados) {
      const antes = simples.aparelho(enderecoDoCertificado(c)).ok;
      if (simples.apresentar(c) && !antes) aprendeu = true;
    }
    for (const r of novo.revogacoes) simples.revogar(r);
    if (aprendeu) await biblioteca?.sincronizarAgora().catch(() => undefined);
  };

  const porteiro: Porteiro = {
    aparelho: (e) => {
      const r = simples.aparelho(e);
      if (!r.ok && r.erro === 'desconhecido') void aprender();
      return r;
    },
    papel: (p, d) => simples.papel(p, d),
  };
  const daPessoa = (a: string) => {
    const x = porteiro.aparelho(a);
    return x.ok && x.pessoa === ap.pessoa;
  };

  biblioteca = await BibliotecaNoNucleo.abrir(
    {
      pessoa: ap.pessoa,
      identidade: ap.identidade,
      geracoes: () => chaves.geracoesDesteAparelho(),
      armazem,
      porteiro,
      canal: canalDoNavegador(nomeDasAbas(ap.pessoa)),
      caminhos: () =>
        grava
          ? [
              new TransportePonte({
                pedir: ponte.pedir as PedirAPonte,
                eu: ap.identidade.endereco,
                temConta: () => {
                  const c = ponte.contaAtual();
                  return !c.carregando && c.conta !== null;
                },
                online: () => navigator.onLine !== false,
                lembranca,
                daPessoa,
              }),
            ]
          : [],
      lider: (nome) => new Lider(nome),
      conflitos: () => simples.conflitos(),
      livros: livrosDoInventario(),
      ...(grava ? { nuvem: nuvemDaPonte } : {}),
    },
    { fecharSemLivros: true },
  );
  if (grava) gravar(GRAVOU + ap.pessoa, String(Date.now()));
  // o cursor de antes do RA-5/M2 sai (a chave nova lê o espaço uma vez desde o começo)
  gravar(`${CURSOR_VELHO}ekfrase.docs.cursor:${ap.identidade.endereco}:${biblioteca.espaco.nome}`, null);
  return { biblioteca, onde: grava ? 'nuvem' : 'aparelho' };
}

/** A biblioteca aberta da pessoa (abre se preciso; a que fechou ao soltar o último livro abre de novo). */
async function bibliotecaDe(ap: AparelhoDosDocumentos): Promise<BibliotecaAberta | null> {
  const antes = atual;
  if (antes && antes.pessoa === ap.pessoa) {
    const b = await antes.aberta;
    if (b && !b.biblioteca.fechado) return b;
    // outra chamada já abriu a nova enquanto esta esperava
    if (atual !== antes) return bibliotecaDe(ap);
  } else if (antes) {
    void antes.aberta.then((b) => b?.biblioteca.fechar());
  }
  const nova = { pessoa: ap.pessoa, aberta: abrirBiblioteca(ap).catch(() => null) };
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
    if ((await chaves.verChaves()).ok === false && !chaves.estadoDasChaves()) return null;
    const ap = chaves.aparelhoParaDocumentos();
    if (!ap) return null;
    let leitura: LeituraNoNucleo | null = null;
    let onde: Onde = 'aparelho';
    // a biblioteca pode fechar entre achá-la e abrir o livro (a tela soltou o último livro): então abre de novo
    for (let vez = 0; vez < 3 && !leitura; vez++) {
      const b = await bibliotecaDe(ap);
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
  return r?.migrou ?? false;
}
