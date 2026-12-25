// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Mandar um e-mail por SMTP, sem biblioteca (o mesmo diálogo do `ponte/src/Email.php`). A senha só vai depois que a conexão
 * está cifrada e o certificado do servidor de e-mail foi conferido.
 */
import { randomBytes } from 'node:crypto';
import { connect as conectar, isIPv6, type Socket } from 'node:net';
import { connect as conectarCifrado } from 'node:tls';

export interface Smtp {
  readonly host: string;
  readonly porta: number;
  /** `ssl`: cifrada desde o começo (465). `tls`: pelo STARTTLS (587). `nenhuma`: só para um servidor de e-mail neste computador. */
  readonly seguranca: 'ssl' | 'tls' | 'nenhuma';
  readonly usuario?: string;
  readonly senha?: string;
  /** O endereço de quem manda. */
  readonly remetente: string;
}

export interface Carta {
  readonly para: string;
  /** O nome de quem manda. */
  readonly nome: string;
  readonly assunto: string;
  readonly texto: string;
  readonly html: string;
}

const ESPERA_MS = 20_000;
const RESPOSTA_MAXIMO = 16 * 1024;

/** Um texto de cabeçalho: sem quebra de linha e, com acento, em pedaços `=?UTF-8?B?…?=` de até 75 letras. */
function cabecalho(t: string): string {
  const limpo = t.replace(/[\r\n]+/g, ' ');
  if (/^[\x20-\x7E]*$/.test(limpo)) return limpo;
  const pedacos: string[] = [''];
  for (const letra of limpo) {
    if (Buffer.byteLength(pedacos.at(-1)! + letra) > 45) pedacos.push('');
    pedacos[pedacos.length - 1] += letra;
  }
  return pedacos.map((p) => `=?UTF-8?B?${Buffer.from(p).toString('base64')}?=`).join('\r\n ');
}

const parte = (tipo: string, conteudo: string): string =>
  `Content-Type: ${tipo}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(conteudo).toString('base64').replace(/.{1,76}/g, '$&\r\n')}`;

/** Os cabeçalhos e o corpo (texto e HTML), prontos para mandar ou para gravar num `.eml`. */
export function montarCarta(remetente: string, c: Carta): string {
  const limite = `ekfrase-${randomBytes(12).toString('hex')}`;
  return [
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `From: ${cabecalho(c.nome)} <${remetente}>`,
    `To: <${c.para}>`,
    `Subject: ${cabecalho(c.assunto)}`,
    `Message-ID: <${randomBytes(16).toString('hex')}@${remetente.slice(remetente.lastIndexOf('@') + 1)}>`,
    'MIME-Version: 1.0',
    'Auto-Submitted: auto-generated',
    `Content-Type: multipart/alternative; boundary="${limite}"`,
    '',
    `--${limite}\r\n${parte('text/plain', c.texto)}--${limite}\r\n${parte('text/html', c.html)}--${limite}--`,
  ].join('\r\n');
}

/** As respostas do servidor de e-mail, uma por vez (cada uma pode ter várias linhas: "250-…" até "250 …"). */
class Conversa {
  private readonly tomada: Socket;
  private lido = '';
  private falha: Error | null = null;
  private acordar: (() => void) | null = null;

  constructor(tomada: Socket) {
    this.tomada = tomada;
    tomada.on('data', this.chegou);
    tomada.on('error', this.caiu);
    tomada.on('close', this.caiu);
  }

  private readonly chegou = (d: Buffer): void => {
    this.lido += d.toString('latin1');
    if (this.lido.length > RESPOSTA_MAXIMO) this.tomada.destroy(new Error('a resposta não acaba'));
    this.acordar?.();
  };

  private readonly caiu = (e?: unknown): void => {
    this.falha ??= e instanceof Error ? e : new Error('a conexão caiu');
    this.acordar?.();
  };

  /** Para de ouvir (antes de cifrar). O que já tinha chegado em claro é jogado fora: ninguém no meio enfia uma resposta. */
  soltar(): void {
    this.tomada.off('data', this.chegou).off('error', this.caiu).off('close', this.caiu);
    // daqui em diante quem conta o tempo e vê a queda é a conexão cifrada que vai por cima desta
    this.tomada.setTimeout(0).on('error', () => undefined);
  }

  async esperar(...codigos: readonly number[]): Promise<void> {
    for (;;) {
      const m = /^(?:\d{3}-[^\n]*\n)*(\d{3})(?: [^\n]*)?\n/.exec(this.lido.replace(/\r\n/g, '\n'));
      if (m) {
        this.lido = this.lido.replace(/\r\n/g, '\n').slice(m[0].length);
        if (!codigos.includes(Number(m[1]))) throw new Error(`o servidor de e-mail respondeu: ${m[0].trim()}`);
        return;
      }
      if (this.falha) throw this.falha;
      await new Promise<void>((ok) => (this.acordar = ok));
    }
  }

  dizer(linha: string, ...codigos: readonly number[]): Promise<void> {
    this.tomada.write(`${linha}\r\n`);
    return this.esperar(...codigos);
  }
}

const servername = (host: string): { servername?: string } => (/^[\d.]+$/.test(host) || isIPv6(host) ? {} : { servername: host });

/** Manda uma carta, ou lança com o que o servidor de e-mail disse. `eu`: o nome com que este servidor se apresenta. */
export async function mandarPorSmtp(s: Smtp, eu: string, c: Carta): Promise<void> {
  const { host, porta: port } = s;
  let tomada: Socket = s.seguranca === 'ssl' ? conectarCifrado({ host, port, ...servername(host) }) : conectar({ host, port });
  const semResposta = (t: Socket) => t.setTimeout(ESPERA_MS, () => t.destroy(new Error('o servidor de e-mail não respondeu')));
  semResposta(tomada);
  try {
    let conversa = new Conversa(tomada);
    await conversa.esperar(220);
    await conversa.dizer(`EHLO ${eu}`, 250);
    if (s.seguranca === 'tls') {
      await conversa.dizer('STARTTLS', 220);
      conversa.soltar();
      tomada = conectarCifrado({ socket: tomada, host, ...servername(host) });
      semResposta(tomada);
      conversa = new Conversa(tomada);
      await conversa.dizer(`EHLO ${eu}`, 250);
    }
    if (s.usuario !== undefined) {
      await conversa.dizer('AUTH LOGIN', 334);
      await conversa.dizer(Buffer.from(s.usuario).toString('base64'), 334);
      await conversa.dizer(Buffer.from(s.senha ?? '').toString('base64'), 235);
    }
    await conversa.dizer(`MAIL FROM:<${s.remetente}>`, 250);
    await conversa.dizer(`RCPT TO:<${c.para}>`, 250, 251);
    await conversa.dizer('DATA', 354);
    // um ponto sozinho encerra a mensagem: no começo de linha, ele vai dobrado
    await conversa.dizer(`${montarCarta(s.remetente, c).replace(/^\./gm, '..')}\r\n.`, 250);
    tomada.write('QUIT\r\n');
  } finally {
    tomada.end();
    tomada.destroySoon();
  }
}
