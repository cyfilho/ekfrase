// SPDX-License-Identifier: MPL-2.0

/**
 * O EKFRASE NO COMPUTADOR (o Motor, X12-5): os links do instalador e o "No computador" dos apps.
 *
 * O link é fixo pela versão do Motor (`sistema/motor/package.json`, o teste `tests/motor-site.test.ts` confere): o
 * site não pode perguntar à API do GitHub (a CSP diz `connect-src 'self'`), e o `releases/latest` do público aponta
 * para o Release mais novo de qualquer tipo (`writer-v`, `writer-os-v`, `motor-v`). Subiu a versão do Motor = sobe aqui.
 */
import { LINKS } from './config.ts';
import { site } from './enderecos.ts';
import type { PedidoDeTroca, RelatoDoApp } from './troca-de-todos.ts';

/** A versão do Motor que a página `/desktop` oferece (a tag `motor-v<versão>` do público). */
export const MOTOR_VERSAO = '0.1.41';

/** Os arquivos do instalador no Release `motor-v<versão>` (os `artifactName` do `electron-builder.yml` do Motor). */
export const INSTALADOR_DO_MOTOR = { windows: 'Ekfrase-Setup.exe', linux: 'Ekfrase.AppImage' } as const;

/** O endereço de um arquivo do Release do Motor. */
export const enderecoDoMotor = (arquivo: string): string => `${LINKS.codigo}/releases/download/motor-v${MOTOR_VERSAO}/${arquivo}`;

/** A página de download (`ekfrase.com/desktop`). */
export const PAGINA_DO_COMPUTADOR = site.pagina('desktop');

/**
 * Esta página está dentro do Motor (o app servido em `app://<id>/`)? Lá, o cartão "No computador" some. A casca de antes e o
 * Writer OS também servem o Writer em `app://writer/`, mas a ponte deles (`ekfraseCasca`) não diz `motor: true`: neles não há
 * menu do Desktop, e a engrenagem do Writer OS é a última do topo.
 */
export const noMotor = (): boolean => {
  if (typeof location === 'undefined' || location.protocol !== 'app:') return false;
  const casca = (globalThis as { ekfraseCasca?: { readonly motor?: boolean } }).ekfraseCasca;
  return !casca || casca.motor === true;
};

/** O `computador` do `EntradaApp` de um app que está no Motor: leva à `/desktop`; dentro do Motor, some. */
export const computadorDoEkfrase = (): { aoEscolher: () => void } | null => (noMotor() ? null : { aoEscolher: () => location.assign(PAGINA_DO_COMPUTADOR) });

/** O endereço completo da página, para quem está fora do site (o Writer de antes, na casca, mostra e copia; não abre link). */
export const ENDERECO_DO_COMPUTADOR = `https://ekfrase.com${PAGINA_DO_COMPUTADOR}`;

/** O servidor do Desktop inteiro (D5): a base da API de agora, a padrão e o último e-mail que entrou nele ('' = nenhum). */
export interface ServidorDoDesktop {
  readonly servidor: string;
  readonly padrao: string;
  readonly email: string;
}

/** O servidor da rede (X13-8), ao lado do da conta: a base da API, o endereço e a chave X25519 dele (hex) e o nome que ele se deu. */
export interface RedeDoDesktop {
  readonly base: string;
  readonly no: string;
  readonly chave: string;
  readonly nome: string;
}

/** Qual fio a página pede: o do servidor da conta, o do da rede, o balcão dele, ou o balcão do que acabou de ser conferido. */
export type FioPedido = 'conta' | 'rede' | 'balcao' | 'balcao-novo';

/** Um fio do ao vivo, como a página o vê: os bytes já vão e vêm cifrados. */
export interface FioDoDesktop {
  mandar(bytes: Uint8Array): void;
  /** Quantos bytes ainda não saíram deste computador. */
  esperando(): number;
  fechar(codigo: number): void;
}

/**
 * A PONTE DO EKFRASE DESKTOP (D2): o que o preload do Motor põe em todo app (`window.ekfraseDesktop`): as versões, pedir as
 * atualizações (a janela do castelo vem com o painel) e receber um `.ekfr` que o Desktop entregou a este app (cada app tem
 * a sua sessão, então a entrega do site, pelo IndexedDB comum, não chega; o processo principal guarda os bytes).
 */
export interface PonteDoDesktop {
  readonly versao: string;
  /** O id do app desta janela e a versão instalada dele. */
  readonly app: string;
  readonly versaoDoApp: string;
  atualizacoes(): Promise<unknown>;
  /** D2b: a janela do castelo vem com a lista dos apps aberta (o Desktop de antes da 0.1.2 não tem). */
  apps?(): Promise<unknown>;
  receber(chave: string): Promise<unknown>;
  /** X12-6: há atualização (do Desktop ou de um app) esperando a pessoa? Para a bolinha na engrenagem do topo. */
  haAtualizacao?(): Promise<unknown>;
  aoMudarAtualizacao?(f: () => void): () => void;
  /** D5 (o Desktop de antes da 0.1.7 não tem): o servidor de todos os apps, conferir um endereço, usar um conferido (`null` = o padrão). */
  servidor?(): Promise<unknown>;
  conferirServidor?(endereco: string): Promise<unknown>;
  usarServidor?(base: string | null): Promise<unknown>;
  /** D5: o e-mail da conta que entrou, para o formulário dos outros apps (`null` = saiu). */
  lembrarEmail?(email: string | null): Promise<unknown>;
  /**
   * X13-5 (o Desktop de antes da 0.1.21 não tem): um WebSocket até o fio do servidor do Desktop, aberto pelo processo principal,
   * que leva os bytes sem ler. A página não escolhe o endereço.
   */
  abrirFio?(o: { aoAbrir(): void; aoChegar(bytes: Uint8Array): void; aoFechar(codigo: number): void }, qual?: FioPedido): FioDoDesktop;
  /** X13-8 (o Desktop de antes da 0.1.35 não tem): o servidor da rede de agora, conferir um endereço, usar o conferido (`null` = tirar). */
  servidorDaRede?(): Promise<unknown>;
  conferirRede?(endereco: string): Promise<unknown>;
  usarRede?(no: string | null): Promise<unknown>;
  /** M1d (o Desktop de antes da 0.1.38 não tem): esta janela foi aberta só para sincronizar, e ninguém a vê. */
  readonly escondida?: boolean;
  /** M1d: o Desktop pede a este app que troque com uma mídia, e o app conta como foi. */
  aoPedirTroca?(f: (p: PedidoDeTroca) => void): void;
  contarTroca?(r: RelatoDoApp): void;
}

/** A ponte do Desktop, ou null (no site, ou um preload que não a pôs). */
export function ponteDoDesktop(): PonteDoDesktop | null {
  if (!noMotor()) return null;
  const p = (globalThis as { ekfraseDesktop?: Partial<PonteDoDesktop> }).ekfraseDesktop;
  return p && typeof p.versao === 'string' && typeof p.atualizacoes === 'function' && typeof p.receber === 'function' ? (p as PonteDoDesktop) : null;
}

let redePedida: Promise<RedeDoDesktop | null> | null = null;
/** O servidor da rede deste Desktop, lido uma vez por página (trocar recarrega as janelas); `null` = não há, ou é o site. */
export function lerRedeDoDesktop(): Promise<RedeDoDesktop | null> {
  const p = ponteDoDesktop();
  if (!p?.servidorDaRede) return Promise.resolve(null);
  redePedida ??= p.servidorDaRede().then(
    (x) => {
      const r = (x ?? {}) as Partial<RedeDoDesktop>;
      return typeof r.base === 'string' && typeof r.no === 'string' && typeof r.chave === 'string' && /^[0-9a-f]{64}$/.test(r.chave) ? { base: r.base, no: r.no, chave: r.chave, nome: typeof r.nome === 'string' ? r.nome : '' } : null;
    },
    () => null,
  );
  return redePedida;
}
