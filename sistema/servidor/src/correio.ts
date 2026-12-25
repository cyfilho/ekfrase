// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O e-mail deste servidor, que é opcional: sem ele, "esqueci a senha" se resolve pelo kit de recuperação (`redefinir.ts`).
 * Quem cuida do servidor põe os dados num `email.json` na pasta dos dados (nunca no Git: tem a senha do e-mail).
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { emailValido } from './pedido.ts';
import { escrever, type Aviso } from './mensagem.ts';
import { mandarPorSmtp, montarCarta, type Smtp } from './smtp.ts';

export interface OpcoesDeEmail {
  /** O endereço em que os apps deste servidor abrem no navegador: é para lá que os links dos e-mails levam. */
  readonly site: string;
  /** Mandar de verdade, ou gravar numa pasta (os testes e o desenvolvimento). */
  readonly envio: Smtp | { readonly pasta: string };
}

const NESTE_COMPUTADOR = ['localhost', '127.0.0.1', '::1'];
const ehTexto = (x: unknown): x is string => typeof x === 'string' && x !== '' && !/[\r\n]/.test(x);

/** Lê o que veio do `email.json`; lança dizendo o que está errado, para quem cuida do servidor. */
export function lerOpcoesDeEmail(x: unknown): OpcoesDeEmail {
  const o = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>;
  const errado = (campo: string, porque: string) => new Error(`email.json, "${campo}": ${porque}`);
  const site = ehTexto(o['site']) ? URL.parse(o['site']) : null;
  if (!site || !['http:', 'https:'].includes(site.protocol) || site.pathname !== '/' || site.search !== '' || site.hash !== '') {
    throw errado('site', 'o endereço em que os apps deste servidor abrem no navegador, só até o domínio (https://exemplo.com)');
  }
  const { host, usuario, senha, remetente } = o;
  const porta = o['porta'] ?? 465;
  const seguranca = o['seguranca'] ?? (porta === 465 ? 'ssl' : 'tls');
  if (!ehTexto(host)) throw errado('host', 'o servidor SMTP (smtp.exemplo.com)');
  if (typeof porta !== 'number' || !Number.isInteger(porta) || porta < 1 || porta > 65535) throw errado('porta', 'um número, como 465 ou 587');
  if (seguranca !== 'ssl' && seguranca !== 'tls' && seguranca !== 'nenhuma') throw errado('seguranca', '"ssl" (porta 465) ou "tls" (porta 587)');
  if (seguranca === 'nenhuma' && !NESTE_COMPUTADOR.includes(host)) throw errado('seguranca', '"nenhuma" só vale para um servidor de e-mail neste computador');
  if (usuario !== undefined && !ehTexto(usuario)) throw errado('usuario', 'o usuário do SMTP');
  if (usuario !== undefined && !ehTexto(senha)) throw errado('senha', 'a senha do SMTP');
  const quem = remetente ?? usuario;
  const de = ehTexto(quem) ? quem.toLowerCase() : '';
  if (!emailValido(de)) throw errado('remetente', 'o e-mail que aparece como remetente');
  return { site: site.origin, envio: { host, porta, seguranca, remetente: de, ...(usuario === undefined ? {} : { usuario, senha: senha as string }) } };
}

/** O fim de um prazo ou a hora de um aviso, no relógio de quem cuida do servidor ("25/12/2026 14:30"). */
export function dataEscrita(d = new Date()): string {
  const n = (x: number) => String(x).padStart(2, '0');
  return `${n(d.getDate())}/${n(d.getMonth() + 1)}/${d.getFullYear()} ${n(d.getHours())}:${n(d.getMinutes())}`;
}

export class Correio {
  readonly site: string;
  private readonly envio: OpcoesDeEmail['envio'];
  private readonly servidor: string;
  private readonly aoErrar: (e: unknown) => void;
  private readonly indo = new Set<Promise<void>>();

  constructor(o: OpcoesDeEmail, servidor: string, aoErrar: (e: unknown) => void) {
    this.site = o.site.replace(/\/+$/, '');
    this.envio = o.envio;
    this.servidor = servidor;
    this.aoErrar = aoErrar;
  }

  /** Manda sem fazer ninguém esperar. O que falha vai para o registro do servidor; quem pediu não fica sabendo. */
  mandar(a: Aviso): void {
    if (!emailValido(a.para)) return;
    const carta = escrever(a, this.site, this.servidor);
    if ('pasta' in this.envio) {
      mkdirSync(this.envio.pasta, { recursive: true, mode: 0o700 });
      const nome = join(this.envio.pasta, `${new Date().toISOString().replace(/\D/g, '')}-${this.vez()}-${randomBytes(2).toString('hex')}`);
      writeFileSync(`${nome}.eml`, montarCarta('nao-responda@ekfrase.local', carta));
      writeFileSync(`${nome}.html`, carta.html);
      return;
    }
    const ida = mandarPorSmtp(this.envio, new URL(this.site).hostname, carta)
      .catch(this.aoErrar)
      .finally(() => this.indo.delete(ida));
    this.indo.add(ida);
  }

  /** Ao desligar: espera o que está a caminho, por pouco tempo. */
  async terminar(ms = 5000): Promise<void> {
    if (this.indo.size === 0) return;
    let fim: NodeJS.Timeout | undefined;
    await Promise.race([Promise.all(this.indo), new Promise((ok) => (fim = setTimeout(ok, ms)))]);
    clearTimeout(fim);
  }

  private contador = 0;
  /** Dois e-mails no mesmo milissegundo ficam na ordem em que saíram. */
  private vez(): string {
    return String(++this.contador).padStart(6, '0');
  }
}
