// SPDX-License-Identifier: MPL-2.0

/**
 * O que o CASTELO recebe do Motor (X12-3; docs/ARQUITETURA.md §11.2 e §11.8), sem Electron, para os testes rodarem no
 * Vitest e o preload e o processo principal usarem os mesmos nomes.
 *
 * O castelo é a casa do Motor: a janela dele (e só ela) ganha, pelo preload, `window.ekfraseMotor` com três pedidos e um
 * aviso. O processo principal confere cada pedido (a janela do castelo, o quadro principal, em `app://castelo/`) e nunca
 * aceita da página um caminho do disco: só o id de um app e a tela dentro dele.
 */
import type { ManifestoApp } from '@ekfrase/motor';
import type { AppOferecido, ResultadoDaInstalacao } from './gerenciador.ts';

// o mesmo `ESQUEMA` do `enderecos.ts`, repetido aqui para o preload não levar o `@ekfrase/motor` junto (só tipos daqui)
const ESQUEMA = 'app';

/** O id do app que é a casa do Motor. */
export const CASA = 'castelo';

/** Os canais entre o preload do castelo e o processo principal. */
export const CANAIS = {
  /** pedido: a lista (`ListaDoMotor`) */
  apps: 'motor:apps',
  /** pedido: abrir um app instalado (`id`, a tela opcional) → `boolean` */
  abrir: 'motor:abrir',
  /** pedido: instalar um app da pasta de pacotes (`id`) → `ResultadoParaOCastelo` */
  instalar: 'motor:instalar',
  /** aviso do processo principal: a lista mudou (instalou ou tirou um app, ou o estado das atualizações) */
  mudou: 'motor:mudou',
  /** pedido: o estado das atualizações (`EstadoDasAtualizacoes`, X12-4) */
  atualizacoes: 'motor:atualizacoes',
  /** pedido: procurar atualizações agora → `EstadoDasAtualizacoes` */
  procurar: 'motor:procurar',
  /** pedido: baixar e instalar a versão nova de um app (`id`) → `ResultadoParaOCastelo` */
  atualizar: 'motor:atualizar',
  /** pedido: o modo das atualizações (`automaticas` | `perguntar` | `manual`) → `boolean` */
  modo: 'motor:modo',
  /** aviso de QUALQUER app ao processo principal: a página desenhou (a vigia da versão nova, X12-4); não leva nada */
  abriu: 'motor:abriu',
  /** pedido do Writer (X12-5; o botão do modo jogo): trazer a janela do castelo → `boolean` */
  casa: 'motor:casa',
  /** pedido de QUALQUER app (D2; o menu do Desktop): mostrar as atualizações (a janela do castelo, com o painel) → `boolean` */
  pedirAtualizacoes: 'motor:pedir-atualizacoes',
  /** aviso do processo principal ao castelo (D2): abrir o menu do Desktop nas atualizações; não leva nada */
  mostrarAtualizacoes: 'motor:mostrar-atualizacoes',
  /** pedido do castelo (D2): o diálogo do sistema para abrir um `.ekfr` e a entrega ao app dono → `ResultadoDoArquivo` */
  abrirArquivo: 'motor:abrir-arquivo',
  /** pedido de QUALQUER app (D2): os bytes de uma entrega feita a ele (`chave`) → `{ nome, bytes }` ou null, uma vez só */
  receber: 'motor:receber',
  /** aviso do processo principal ao app dono com a janela já aberta (D2): uma entrega nova (`chave`) */
  entrega: 'motor:entrega',
  /**
   * pedido do castelo (D2c): o que aconteceu com o último `.ekfr` que o sistema mandou abrir (o duplo clique) e não abriu
   * → `ResultadoDoArquivo` ou null; uma vez só
   */
  recadoDoArquivo: 'motor:recado-do-arquivo',
  /** aviso do processo principal ao castelo aberto (D2c): há um recado do arquivo do sistema para pedir */
  haRecado: 'motor:ha-recado',
} as const;

/** A lista que o castelo recebe: os manifestos dos apps instalados e o que dá para instalar. Nenhum caminho do disco. */
export interface ListaDoMotor {
  readonly instalados: readonly ManifestoApp[];
  readonly oferecidos: readonly AppOferecido[];
}

/**
 * O resultado de instalar, do jeito que o castelo mostra: `conferencia` (o lacre, o tamanho, o SHA-256, o pacote ou o
 * manifesto não bateu), `sem-pacote` (o catálogo ou o arquivo não está na pasta), `nada-novo`, `disco` ou `id`.
 */
export type ResultadoParaOCastelo = { readonly ok: true } | { readonly ok: false; readonly motivo: 'conferencia' | 'sem-pacote' | 'nada-novo' | 'disco' | 'id' | 'sem-rede' };

export function resultadoParaOCastelo(r: ResultadoDaInstalacao | { readonly ok: false; readonly motivo: 'sem-rede' | 'sem-catalogo' }): ResultadoParaOCastelo {
  if (r.ok) return { ok: true };
  switch (r.motivo) {
    case 'sem-catalogo':
    case 'sem-arquivo':
      return { ok: false, motivo: 'sem-pacote' };
    case 'nada-novo':
    case 'disco':
    case 'id':
    case 'sem-rede':
      return { ok: false, motivo: r.motivo };
    default:
      return { ok: false, motivo: 'conferencia' };
  }
}

/**
 * O que o castelo ouve depois de "Abrir arquivo .ekfr" (D2): o app que abriu, ou por que não abriu. `app` é o id do app
 * dono que o arquivo diz (para o castelo dizer o nome); `importar` = o app está instalado, mas não recebe entregas (abre-se
 * ele, e o arquivo entra pelo Importar dele). Nenhum caminho do disco.
 */
export type ResultadoDoArquivo =
  | { readonly ok: true; readonly app: string }
  | { readonly ok: false; readonly motivo: 'cancelou' | 'grande' | 'ilegivel' }
  | { readonly ok: false; readonly motivo: 'arquivo'; readonly erro: string }
  | { readonly ok: false; readonly motivo: 'app-desconhecido' | 'tipo-desconhecido' | 'versao-nova' | 'nao-instalado' | 'importar'; readonly app: string };

/** Os apps que recebem um arquivo entregue (`/<app>/app/abrir/<chave>`, o `receber` do `@ekfrase/arquivo`). */
export const RECEBEM_ARQUIVO: ReadonlySet<string> = new Set(['writer', 'maker']);

/** A chave de uma entrega: um UUID (o `chaveNoEndereco` do `@ekfrase/arquivo` só aceita esse formato). */
export const CHAVE_DA_ENTREGA = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

/** O endereço é o do castelo no Motor (`app://castelo/…`)? */
export function ehDoCastelo(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === `${ESQUEMA}:` && u.host === CASA;
  } catch {
    return false;
  }
}
