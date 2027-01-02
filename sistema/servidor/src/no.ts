// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O DESCRITOR deste servidor (`GET no`; `docs/protocolo/nos/`): quem ele é, por onde se chega e o que faz, assinado por ele. A rota é
 * aberta, e por isso o descritor só leva o caminho que quem ligou o servidor mandou dizer: um endereço da casa não sai sozinho.
 *
 * A chave de assinar nasce na primeira vez e fica no banco; a de cifrar é a do fio ao vivo. Copiar a pasta leva as duas, e o nó continua o mesmo.
 */
import { assinarDescritor, CAMINHOS_DO_NO, doBase64url, enderecoDe, identidadeDaSemente, nomeDoNo, nomePeloEndereco, novaSementeDeAparelho, paraBase64url, type CaminhoDoNo, type DescritorDeNo, type Identidade } from '@ekfrase/identidade';
import type { ParX25519 } from '@ekfrase/transporte';
import type { NetworkInterfaceInfo } from 'node:os';
import type { Banco } from './banco.ts';
import { doServidor } from './segredo.ts';

const VALIDADE = 30 * 86_400_000;
/** De quanto em quanto tempo ele se assina de novo, se nada mudou. */
const RENOVAR = 3_600_000;

/** Um IPv4 que só existe dentro de uma rede (casa, escola, VPN). */
const daRedeLocal = (ip: string): boolean => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip);

/**
 * Por onde se chega a este computador na rede em que ele está, para o descritor. Quem escuta só para si não diz nada, e um endereço da
 * internet nunca sai daqui sozinho: esse, quem cuida do servidor escreve.
 */
export function caminhosDaRede(escuta: string, porta: number, placas: NodeJS.Dict<NetworkInterfaceInfo[]>): CaminhoDoNo[] {
  const todos = escuta === '0.0.0.0' || escuta === '::';
  const ips = todos ? Object.values(placas).flatMap((p) => p ?? []).filter((p) => p.family === 'IPv4' && !p.internal).map((p) => p.address) : [escuta];
  return ips.filter(daRedeLocal).slice(0, CAMINHOS_DO_NO).map((ip) => ({ tipo: 'http', rede: 'local', url: `http://${ip}:${porta}/` }));
}

export class NoDoServidor {
  readonly #b: Banco;
  readonly #nome: string;
  readonly #caminhos: () => readonly CaminhoDoNo[];
  readonly #quem: Identidade;
  #feito: { readonly descritor: DescritorDeNo; readonly caminhos: string; readonly quando: number } | null = null;

  constructor(b: Banco, fio: ParX25519, nome: string, caminhos: () => readonly CaminhoDoNo[]) {
    this.#b = b;
    this.#nome = nome;
    this.#caminhos = caminhos;
    const semente = doBase64url(doServidor(b, 'no', () => paraBase64url(novaSementeDeAparelho())));
    if (semente?.length !== 32) throw new Error('a chave do nó não se lê no banco');
    const { publicas, segredos } = identidadeDaSemente(semente);
    const juntas = { assinar: publicas.assinar, cifrar: fio.publica };
    this.#quem = { endereco: enderecoDe(juntas), publicas: juntas, segredos: { assinar: segredos.assinar, cifrar: fio.segredo } };
  }

  /**
   * Os nomes deste servidor nos pedidos assinados (identidade §17): o da chave dele e, se ele atende por `https`, a origem que quem cuida dele
   * escreveu nos caminhos. O cabeçalho do pedido não entra aqui: quem repassa um desafio de outro servidor repassa também o cabeçalho.
   */
  nomes(): readonly string[] {
    const https = this.#caminhos().flatMap((c) => (c.tipo === 'http' ? (nomePeloEndereco(c.url) ?? []) : []));
    return [nomeDoNo(this.#quem.endereco), ...https];
  }

  descritor(agora = Date.now()): DescritorDeNo {
    const caminhos = this.#caminhos();
    const marca = JSON.stringify(caminhos);
    const f = this.#feito;
    if (f && f.caminhos === marca && agora >= f.quando && agora < f.quando + RENOVAR) return f.descritor;
    // o descritor novo tem sempre a data maior, mesmo que o relógio do computador tenha voltado: é por ela que os outros escolhem
    const quando = Math.max(agora, Number(this.#b.valor("SELECT valor FROM id_servidor WHERE nome = 'no-quando'") ?? 0) + 1);
    const nome = [...this.#nome.normalize('NFC').replace(/[\p{Cc}\p{Cs}\u2028\u2029]/gu, ' ').trim()].slice(0, 60).join('').trim() || 'Ekfrase';
    const descritor = assinarDescritor(this.#quem, { nome, caminhos, servicos: ['guardar'], quando, validade: VALIDADE });
    this.#b.executar("INSERT INTO id_servidor (nome, valor) VALUES ('no-quando', ?) ON CONFLICT (nome) DO UPDATE SET valor = excluded.valor", String(quando));
    this.#feito = { descritor, caminhos: marca, quando: agora };
    return descritor;
  }
}
