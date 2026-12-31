// SPDX-License-Identifier: MPL-2.0

/**
 * O SERVIDOR DA REDE (X13-8; docs/ARQUITETURA.md §11.9), sem Electron: um segundo caminho para os documentos, ao lado do servidor da
 * conta (`servidor.ts`). Um só para todos os apps, em `<userData>/motor/servidor-da-rede.json`, com a chave que o descritor dele deu: é
 * por ela que a página sabe com quem fala, qualquer que seja o endereço. Nenhum pedido HTTP com a conta vai para lá, só os fios cifrados.
 *
 * Como no servidor da conta, só entra aqui quem a pessoa autorizou na pergunta do próprio Desktop e respondeu como servidor Ekfrase
 * nesta sessão (`propor`). A página nunca diz para onde ir: ela pede o fio da rede, ou o do servidor que acabou de ser conferido.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { lerDescritor } from '@ekfrase/identidade';
import { baseDoServidor } from '@ekfrase/writer-nucleo';
import { gravarInteiro } from '../../writer-os/casca/src/motor/pastas.ts';

export interface DaRede {
  /** A base da API dele (`http://192.168.0.10:4747/api/v1/`). */
  readonly base: string;
  /** O endereço do servidor, que sai da chave dele. */
  readonly no: string;
  /** A chave X25519 do fio (hex). */
  readonly chave: string;
  /** O nome que ele se deu. */
  readonly nome: string;
}

const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');
const origemDe = (base: string): string => new URL(base).origin;

/** Pergunta a um servidor quem ele é (`GET no`) e confere a assinatura do descritor; `null` = ele não diz, ou não confere. */
export async function quemE(base: string, buscar: typeof fetch): Promise<DaRede | null> {
  try {
    const r = await buscar(`${base}no`, { method: 'GET', headers: { Accept: 'application/json' } });
    const no = lerDescritor(((await r.json()) as { descritor?: unknown }).descritor);
    return no ? { base, no: no.endereco, chave: hex(no.publicas.cifrar), nome: no.nome.slice(0, 80) } : null;
  } catch {
    return null;
  }
}

function ler(x: unknown): DaRede | null {
  const j = (x ?? {}) as Partial<Record<keyof DaRede, unknown>>;
  const base = typeof j.base === 'string' ? baseDoServidor(j.base) : null;
  if (!base || typeof j.no !== 'string' || !/^[0-9a-f]{32}$/.test(j.no) || typeof j.chave !== 'string' || !/^[0-9a-f]{64}$/.test(j.chave)) return null;
  return { base, no: j.no, chave: j.chave, nome: typeof j.nome === 'string' ? j.nome.slice(0, 80) : '' };
}

export class ServidorDaRede {
  readonly #arquivo: string;
  readonly #daConta: () => string;
  #guardado: DaRede | null = null;
  #proposto: DaRede | null = null;

  /** `daConta`: a base do servidor da conta, que nunca é também o da rede. */
  constructor(o: { arquivo: string; daConta: () => string }) {
    this.#arquivo = o.arquivo;
    this.#daConta = o.daConta;
    if (!existsSync(o.arquivo)) return;
    try {
      this.#guardado = ler(JSON.parse(readFileSync(o.arquivo, 'utf8')));
    } catch {
      // estragado: a pessoa põe o endereço de novo
    }
  }

  #outro(d: DaRede | null): DaRede | null {
    return d && origemDe(d.base) !== origemDe(this.#daConta()) ? d : null;
  }

  /** O servidor da rede de agora, ou `null`: não há, ou a conta passou a ser dele. */
  get agora(): DaRede | null {
    return this.#outro(this.#guardado);
  }

  /** O que acabou de responder a uma conferência e ainda não foi escolhido. */
  get proposto(): DaRede | null {
    return this.#outro(this.#proposto);
  }

  /** Este respondeu com um descritor que confere. `false` = é o próprio servidor da conta. */
  propor(d: DaRede): boolean {
    this.#proposto = d;
    return this.proposto !== null;
  }

  /** Passa a ser o proposto, se é dele que a página fala. Grava antes de valer: se o disco não deixar, lança. */
  usar(no: unknown): boolean {
    const d = this.proposto;
    if (!d || d.no !== no) return false;
    gravarInteiro(this.#arquivo, `${JSON.stringify({ v: 1, ...d }, null, 2)}\n`);
    this.#guardado = d;
    this.#proposto = null;
    return true;
  }

  esquecer(): void {
    rmSync(this.#arquivo, { force: true });
    this.#guardado = null;
  }
}
