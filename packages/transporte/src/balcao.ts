// SPDX-License-Identifier: MPL-2.0

/**
 * ENTRAR NUM SERVIDOR DA REDE (X13-8; `docs/protocolo/transporte/README.md` §5.13): a pessoa cuja conta é do ekfrase.com apresenta os
 * aparelhos dela a um Servidor Ekfrase, com o código dele, uma vez. Daí em diante ele os reconhece pela chave, e o fio ao vivo abre.
 * O mesmo pedido, sem o código, leva a um servidor que já conhece a pessoa um aparelho novo, uma revogação ou a chave de caixa nova.
 *
 * O pedido vai por um fio cifrado à parte (`GET rede/entrar`), que só abre com a chave que o descritor do servidor deu.
 */
import { hexToBytes } from '@noble/hashes/utils.js';
import { enderecoDoServidor } from './ao-vivo.ts';
import { FioCifrado, type Soquete, type TemposDoFio } from './fio.ts';
import type { ParX25519 } from './noise.ts';
import type { RespostaDaPonte } from './ponte.ts';
import { escreverRecado, lerRecado } from './recados.ts';

/** O que se apresenta: a declaração da chave de caixa da pessoa e os aparelhos dela, com as revogações. */
export interface PedidoDeEntradaNaRede {
  readonly codigo?: string;
  readonly caixa: unknown;
  readonly aparelhos: ReadonlyArray<{ readonly certificado: unknown; readonly revogacao: unknown }>;
}

export interface OpcoesDoBalcao {
  /** Abre um soquete até o balcão do servidor; lança se não há como. */
  abrir(): Soquete;
  /** O endereço deste aparelho (hex). */
  readonly eu: string;
  readonly chave: ParX25519;
  /** A chave X25519 do servidor, tirada do descritor dele. */
  readonly servidor: Uint8Array;
  readonly pedido: PedidoDeEntradaNaRede;
  /** Quanto esperar pela resposta (ms). */
  readonly espera?: number;
  readonly tempos?: Partial<TemposDoFio>;
}

/** A resposta do servidor; `null` = não deu para falar com ele; `servidor-mudou` = quem respondeu não tem a chave dele. */
export function entrarNaRede(o: OpcoesDoBalcao): Promise<RespostaDaPonte | null> {
  return new Promise((ok) => {
    let soquete: Soquete;
    try {
      soquete = o.abrir();
    } catch {
      return ok(null);
    }
    const fio = new FioCifrado({
      soquete,
      comeca: true,
      chave: o.chave,
      apresentar: hexToBytes(o.eu),
      maximo: 64 * 1024,
      doOutro: o.servidor,
      conferir: () => ({ aparelho: enderecoDoServidor(o.servidor), pessoa: '' }),
      ...(o.tempos ? { tempos: o.tempos } : {}),
    });
    const acabar = (r: RespostaDaPonte | null) => {
      clearTimeout(relogio);
      ok(r);
      fio.fechar();
    };
    const relogio = setTimeout(() => acabar(null), o.espera ?? 20_000);
    fio.aoChegar((b) => {
      const r = lerRecado(b);
      if (r?.tipo === 'resposta') acabar(typeof r.corpo['ok'] === 'boolean' ? (r.corpo as RespostaDaPonte) : null);
    });
    fio.aoMudar((aberto) => {
      if (aberto) fio.mandar(escreverRecado({ tipo: 'pedido', n: 1, metodo: 'POST', rota: 'rede/entrar', corpo: o.pedido }));
      // com a chave certa, o servidor sempre abre a primeira mensagem
      else acabar(fio.fim() === 'formato' ? { ok: false, erro: 'servidor-mudou' } : null);
    });
  });
}
