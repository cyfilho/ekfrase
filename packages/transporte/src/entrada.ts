// SPDX-License-Identifier: MPL-2.0

/**
 * OS ARQUIVOS DE ENTRAR NA CONTA POR UMA MÍDIA (M1; `docs/protocolo/transporte/README.md` §3.1): o pedido do aparelho que nunca vê a
 * internet e a resposta de quem aprovou. O que vai dentro é da identidade (§16, `por-midia.ts`); aqui é só o `.ekfr` em volta, para a
 * pessoa ver na mídia arquivos do Ekfrase e o "Trazer de uma mídia" saber o que achou (`oQueEh`).
 *
 * Os dois são pequenos e não passam de `ENTRADA_MAXIMA`.
 */
import { ErroArquivo, gravarEkfr, lerEkfr } from '@ekfrase/arquivo/ekfr';
import { bytesCanonicos, lerPedidoDeEntrada, type FichaConferida, type PedidoDeEntrada, type RespostaDeEntrada, type ValorCanonico } from '@ekfrase/identidade';

export const FORMATO_DA_ENTRADA = '1.0.0';
export const ENTRADA_MAXIMA = 1024 * 1024;
const TIPO_DO_PEDIDO = 'pedido-de-entrada';
const TIPO_DA_RESPOSTA = 'resposta-de-entrada';
const DENTRO = 'entrada.json';

export type ArquivoDaMidia =
  /** a troca de documentos: `lerPacote` */
  | { readonly tipo: 'pacote' }
  /** alguém quer entrar na conta: falta o código */
  | { readonly tipo: 'pedido'; readonly pedido: PedidoDeEntrada; readonly ficha: FichaConferida }
  /** a resposta a um pedido: quem pediu a confere (`receberResposta`) */
  | { readonly tipo: 'resposta'; readonly resposta: unknown }
  | { readonly tipo: 'nenhum'; readonly erro: 'nao-e-ekfr' | 'outro-tipo' | 'versao-nova' | 'formato' };

const gravar = (tipo: string, valor: unknown, gravadoPor: string): Uint8Array =>
  gravarEkfr({ app: 'nucleo', tipo, formato: FORMATO_DA_ENTRADA, gravadoPor }, { [DENTRO]: bytesCanonicos(valor as ValorCanonico) });

export const gravarPedidoDeEntrada = (p: PedidoDeEntrada, gravadoPor: string): Uint8Array => gravar(TIPO_DO_PEDIDO, p, gravadoPor);
export const gravarRespostaDeEntrada = (r: RespostaDeEntrada, gravadoPor: string): Uint8Array => gravar(TIPO_DA_RESPOSTA, r, gravadoPor);

/** `ekfrase-pedido-<8 letras do aparelho>.ekfr`: um por aparelho, e o novo fica no lugar do de antes. */
export const nomeDoPedido = (aparelho: string): string => `ekfrase-pedido-${aparelho.slice(0, 8)}.ekfr`;
export const nomeDaResposta = (aparelho: string): string => `ekfrase-resposta-${aparelho.slice(0, 8)}.ekfr`;

/** O que é este arquivo que veio de uma mídia? Nunca lança. */
export function oQueEh(bytes: Uint8Array): ArquivoDaMidia {
  const nada = (erro: Extract<ArquivoDaMidia, { tipo: 'nenhum' }>['erro']) => ({ tipo: 'nenhum', erro }) as const;
  let a: ReturnType<typeof lerEkfr>;
  try {
    a = lerEkfr(bytes, { total: ENTRADA_MAXIMA, arquivos: 8 });
  } catch (e) {
    // passou do teto da entrada: só pode ser um pacote, e quem confere é o `lerPacote`
    if (e instanceof ErroArquivo && e.codigo === 'grande') return { tipo: 'pacote' };
    return nada(e instanceof ErroArquivo && e.codigo === 'envelope-novo' ? 'versao-nova' : 'nao-e-ekfr');
  }
  const { app, tipo, formato } = a.envelope;
  if (app !== 'nucleo') return nada('outro-tipo');
  if (tipo === 'pacote') return { tipo: 'pacote' };
  if (tipo !== TIPO_DO_PEDIDO && tipo !== TIPO_DA_RESPOSTA) return nada('outro-tipo');
  if (Number(/^(\d+)\./.exec(formato)?.[1]) > 1) return nada('versao-nova');
  let dentro: unknown;
  try {
    dentro = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(a.arquivos[DENTRO] ?? new Uint8Array()));
  } catch {
    return nada('formato');
  }
  if (tipo === TIPO_DA_RESPOSTA) return { tipo: 'resposta', resposta: dentro };
  const p = lerPedidoDeEntrada(dentro);
  return p ? { tipo: 'pedido', ...p } : nada('formato');
}
