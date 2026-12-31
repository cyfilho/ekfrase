// SPDX-License-Identifier: MPL-2.0
/**
 * O que os testes do protocolo têm em comum (não é teste): o "navegador" e o pacote das chaves, como o app os faz. Serve à
 * ponte (`ponte.test.ts`) e ao Servidor Ekfrase (`servidor.test.ts`).
 */
import {
  apresentarAparelho,
  assinarCofre,
  declararCaixa,
  derivarDaSenha,
  fecharCofre,
  guardarSemente,
  identidadeDaSemente,
  novaPessoa,
  novoAparelho,
  novosParametros,
  paraBase64url as b64,
  provarSessao,
  type ParametrosDaSenha,
} from '@ekfrase/identidade';

/** A ponte que o `ponte.test.ts` liga. */
const PONTE_DO_TESTE = `http://127.0.0.1:${8091 + 20 * Number(process.env['EKFRASE_PONTE_PARTE'] ?? 0)}/api/v1/`;

/** Um "navegador" mínimo: guarda o cookie da sessão e o token CSRF. */
export class Cliente {
  /** O servidor com quem ele fala (a ponte principal, outra com outros segredos, ou o Servidor Ekfrase). */
  readonly raiz: string;
  constructor(raiz = PONTE_DO_TESTE) {
    this.raiz = raiz;
  }
  cookie = '';
  lembrar = '';
  csrf = '';
  /** O desafio da sessão (o aparelho o assina para provar que é ele). */
  desafio = '';
  /** Mexe no corpo antes de mandar (o bloco "X4" põe o sal do espaço, como o app). */
  static antes: ((rota: string, corpo: unknown) => unknown) | null = null;
  /** Outro caminho até o servidor (o fio ao vivo, `servidor-aovivo.test.ts`); `null` = este pedido vai pelo HTTP. */
  static fio: ((c: Cliente, metodo: 'GET' | 'POST', rota: string, corpo: unknown) => Promise<{ status: number; dados: Record<string, unknown> }> | null) | null = null;
  async pedir(metodo: 'GET' | 'POST', rota: string, corpo?: unknown, semCsrf = false) {
    if (Cliente.antes && corpo !== undefined) corpo = Cliente.antes(rota, corpo);
    const peloFio = semCsrf ? null : Cliente.fio?.(this, metodo, rota, corpo);
    if (peloFio) return peloFio;
    const r = await fetch(this.raiz + rota, {
      method: metodo,
      headers: {
        ...(this.cookie || this.lembrar ? { Cookie: [this.cookie, this.lembrar].filter(Boolean).join('; ') } : {}),
        ...(metodo === 'POST' && !semCsrf ? { 'X-CSRF-Token': this.csrf, 'Content-Type': 'application/json' } : {}),
      },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
    for (const c of r.headers.getSetCookie()) {
      const par = c.split(';')[0]!;
      if (par.startsWith('ekfrase=')) this.cookie = par;
      if (par.startsWith('ekfrase_lembrar=')) this.lembrar = /=(deleted)?$/.test(par) ? '' : par;
    }
    const dados = (await r.json()) as Record<string, unknown>;
    if (typeof dados['csrf'] === 'string') this.csrf = dados['csrf'];
    if (typeof dados['desafio'] === 'string') this.desafio = dados['desafio'];
    const ch = dados['chaves'] as { desafio?: unknown } | undefined;
    if (ch && typeof ch.desafio === 'string') this.desafio = ch.desafio;
    return { status: r.status, dados };
  }
}

/** O pacote das chaves de uma conta (criar conta, trocar a conta de antes, redefinir a de antes, a pessoa nova). */
export async function fazerChaves(desafio: string, senha: string, o: { kdf?: ParametrosDaSenha; semente?: Uint8Array; nome?: string } = {}) {
  const semente = o.semente ?? novaPessoa('pt').kit.semente;
  const pessoa = identidadeDaSemente(semente);
  const kdf = o.kdf ?? novosParametros();
  const senhaK = await derivarDaSenha(senha, kdf);
  const cofre = fecharCofre(semente, senhaK.cofre, kdf);
  const aparelho = novoAparelho().identidade;
  const certificado = apresentarAparelho(pessoa, aparelho, o.nome ?? 'Notebook de teste');
  const { guarda, guardado } = guardarSemente(semente, aparelho.endereco);
  return {
    chaves: {
      entrar: b64(senhaK.entrar),
      cofre,
      assinatura_cofre: assinarCofre(pessoa, cofre),
      caixa: declararCaixa(semente, 1),
      certificado,
      guarda: b64(guarda),
      prova: provarSessao(aparelho, desafio),
    },
    semente,
    pessoa,
    aparelho,
    certificado,
    guardado,
    kdf,
    chaveDoCofre: senhaK.cofre,
  };
}
export type Chaves = Awaited<ReturnType<typeof fazerChaves>>;
export type Resposta = Awaited<ReturnType<Cliente['pedir']>>;

/** Entra como o app numa conta com chaves: os parâmetros, o Argon2id, a chave de entrar. */
export async function entrarComSenha(c: Cliente, email: string, senha: string) {
  if (!c.csrf) await c.pedir('GET', 'conta/eu');
  const p = await c.pedir('POST', 'conta/parametros', { email });
  const ch = await derivarDaSenha(senha, p.dados['kdf'] as ParametrosDaSenha);
  return c.pedir('POST', 'conta/entrar', { email, entrar: b64(ch.entrar) });
}

/** A prova da senha de agora (`entrar_atual`) numa conta com chaves. */
export async function provaDaSenha(c: Cliente, senha: string) {
  const e = await c.pedir('GET', 'chaves/eu');
  const kdf = (e.dados['chaves'] as { kdf: ParametrosDaSenha }).kdf;
  return b64((await derivarDaSenha(senha, kdf)).entrar);
}
