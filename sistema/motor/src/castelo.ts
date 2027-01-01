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
  /**
   * pedido de QUALQUER app (D2; o menu do Desktop): mostrar as atualizações (a janela do castelo, com o painel) → `boolean`;
   * com `'apps'` (D2b), a lista dos apps
   */
  pedirAtualizacoes: 'motor:pedir-atualizacoes',
  /** aviso do processo principal ao castelo (D2): abrir o menu do Desktop nas atualizações (ou, D2b, `'apps'`) */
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
  /**
   * pedido do castelo (D2b, a tela dos apps): desinstalar um app (`id`, `guardar`: guardar os dados que ele deixou na sessão)
   * → `boolean`. Nunca o castelo.
   */
  desinstalar: 'motor:desinstalar',
  /** pedido do castelo (X12-6): baixar (só a diferença quando há `.blockmap` e base) e preparar a atualização do Motor */
  atualizarPrograma: 'motor:atualizar-programa',
  /** pedido do castelo (X12-6): fechar o Writer salvando tudo, aplicar a atualização pronta do Motor e reiniciar → `boolean` */
  reiniciarPrograma: 'motor:reiniciar-programa',
  /** pedido de QUALQUER app (X12-6; a bolinha na engrenagem do topo): há atualização esperando a pessoa? → `boolean` */
  haAtualizacao: 'motor:ha-atualizacao',
  /** aviso do processo principal a todo app (X12-6): o estado da bolinha de atualização mudou */
  avisoAtualizacao: 'motor:aviso-atualizacao',
  /** aviso do processo principal ao castelo (D5): o andamento de instalar, atualizar ou desinstalar (`Andamento`) */
  andamento: 'motor:andamento',
  /** pedido de QUALQUER app (D5): o servidor do Desktop e o último e-mail que entrou → `ServidorParaOApp` ou null */
  servidor: 'motor:servidor',
  /** pedido de QUALQUER app (D5): este endereço é de um servidor Ekfrase? → o resultado do `conferirServidor` */
  conferirServidor: 'motor:conferir-servidor',
  /** pedido de QUALQUER app (D5): usar um servidor conferido (ou `null`: o padrão) no Desktop inteiro → `boolean` */
  usarServidor: 'motor:usar-servidor',
  /** pedido de QUALQUER app (D5): o e-mail que acabou de entrar (para os outros apps) ou `null` (saiu) → `boolean` */
  lembrarEmail: 'motor:lembrar-email',
  /** pedido de QUALQUER app (X13-8): o servidor da rede de agora → `DaRede` ou null */
  servidorDaRede: 'motor:servidor-da-rede',
  /** pedido de QUALQUER app (X13-8): há um servidor Ekfrase neste endereço, e quem é ele? → `RedeConferida` */
  conferirRede: 'motor:conferir-rede',
  /** pedido de QUALQUER app (X13-8): usar o servidor da rede que acabou de ser conferido (o endereço da chave) ou `null` (tirar) → `boolean` */
  usarRede: 'motor:usar-rede',
  /** pedido de QUALQUER app (X13-5): abrir, mandar ou fechar um fio do ao vivo (`n`, `abrir` | `mandar` | `fechar`, o `QualFio`, os bytes ou o código) */
  fio: 'motor:fio',
  /** aviso do processo principal ao app dono do fio (X13-5): `AvisoDoFio` */
  avisoDoFio: 'motor:aviso-do-fio',
  /** pedido do castelo (30/12/2026; `midia.ts`): as mídias USB ligadas → `MidiaNaTela[]`; com `true`, relê antes o que está ligado */
  midias: 'motor:midias',
  /** pedido do castelo: o que dá para levar a uma mídia, com a versão e o tamanho → `OpcaoDaMidia[]`, ou null (sem internet) */
  opcoesDaMidia: 'motor:opcoes-da-midia',
  /** pedido do castelo: levar as atualizações a uma mídia (`id` da lista, e os itens escolhidos; sem eles, a escolha que já está nela) → `boolean` */
  escolherMidia: 'motor:escolher-midia',
  /** pedido do castelo: parar de levar e tirar da mídia o que o Desktop pôs nela (`id`) → `boolean` */
  largarMidia: 'motor:largar-midia',
  /** aviso do processo principal ao castelo: a lista das mídias mudou (`MidiaNaTela[]`) */
  midiasMudaram: 'motor:midias-mudaram',
  /** pedido do castelo (M3; `gravador.ts`): abrir a janela do Gravador do Writer OS → `boolean` */
  gravador: 'motor:gravador',
  /** pedido do castelo (M1d; `troca-de-todos.ts`): todos os apps instalados trocam com uma mídia (`id`, o modo) → `boolean` */
  trocarTodos: 'motor:trocar-todos',
  /** pedido do castelo (M1d): a senha da pasta do Writer trancado, para esta vez (o `id` da mídia, a senha) → `{ ok }` ou o erro */
  trocarWriter: 'motor:trocar-writer',
  /** pedido do castelo (M1d): parar a troca com uma mídia, ou esquecer a que saiu no meio (`id`) */
  pararTroca: 'motor:parar-troca',
  /** pedido do castelo (M1d): como está a troca de cada app → `TrocaNaMidia[]` */
  trocaDeTodos: 'motor:troca-de-todos',
  /** aviso do processo principal ao castelo (M1d): a troca de um app andou (`TrocaNaMidia[]`) */
  trocaMudou: 'motor:troca-mudou',
  /** pergunta do preload de QUALQUER app, ao carregar (M1d; síncrona): esta janela foi aberta só para sincronizar? → `boolean` */
  escondida: 'motor:escondida',
  /** aviso de QUALQUER app (M1d): a página já atende os pedidos de troca */
  ouvindoTroca: 'motor:ouvindo-troca',
  /** aviso do processo principal a um app (M1d): troque com esta mídia (`PedidoDeTroca`) */
  pedirTroca: 'motor:pedir-troca',
  /** aviso de QUALQUER app (M1d): como foi a troca dele, e só dele (`RelatoDoApp`) */
  contarTroca: 'motor:contar-troca',
} as const;

/** Canais IPC exclusivos da janela da Biblioteca (`app://biblioteca/`): acervo sob demanda na pasta «Biblioteca Ekfrase». */
export const CANAIS_BIBLIOTECA = {
  estado: 'biblioteca:estado',
  sincronizar: 'biblioteca:sincronizar',
  escolherPasta: 'biblioteca:escolher-pasta',
  baixar: 'biblioteca:baixar',
  excluirArquivos: 'biblioteca:excluir-arquivos',
  abrirPasta: 'biblioteca:abrir-pasta',
  abrirArquivo: 'biblioteca:abrir-arquivo',
  andamento: 'biblioteca:andamento',
} as const;

/** Uma linha da tela dos apps (D2b): instalado ou não, a versão, o tamanho e o que dá para fazer. */
export interface AppNaLista {
  readonly id: string;
  /** a versão instalada, ou `null` (não está instalado) */
  readonly versao: string | null;
  /** instalado: quanto ocupa no disco; não instalado: o tamanho do pacote; em bytes, ou `null` (não se sabe) */
  readonly tamanho: number | null;
  /** não instalado: a versão que dá para instalar; instalado: a versão nova (há atualização); `null` = nada */
  readonly oferta: string | null;
  /** é a casa (o castelo): sempre instalado, sem Desinstalar */
  readonly casa: boolean;
}

/** A lista que o castelo recebe: os manifestos dos apps instalados e o que dá para instalar. Nenhum caminho do disco. */
export interface ListaDoMotor {
  readonly instalados: readonly ManifestoApp[];
  readonly oferecidos: readonly AppOferecido[];
  /** a tela dos apps (D2b): os instalados e os que a pasta ou o Release oferecem, o castelo primeiro */
  readonly apps: readonly AppNaLista[];
}

/** O que todo app sabe do servidor do Desktop (D5): a base da API de agora, a padrão e o último e-mail que entrou nele. */
export interface ServidorParaOApp {
  readonly servidor: string;
  readonly padrao: string;
  readonly email: string;
}

/** Dá para desinstalar este app pela tela dos apps? Qualquer id de app, menos a casa. */
export const podeDesinstalar = (id: unknown): id is string => typeof id === 'string' && /^[a-z][a-z0-9-]{1,31}$/.test(id) && id !== CASA;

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
  | { readonly ok: false; readonly motivo: 'app-desconhecido' | 'tipo-desconhecido' | 'versao-nova' | 'nao-instalado' | 'importar'; readonly app: string }
  /** D4: o atalho de um app que não está mais instalado (um atalho velho); o castelo abre na lista e diz isso */
  | { readonly ok: false; readonly motivo: 'atalho'; readonly app: string };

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
