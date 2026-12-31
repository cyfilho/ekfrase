// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Liga o servidor pela linha de comando:
 *
 *   node sistema/servidor/src/principal.ts --pasta <pasta dos dados> [--porta 4747] [--endereco 127.0.0.1] [--nome <nome>]
 *     [--caminho <endereço>]… [--trocar-codigo]
 *
 * O endereço de sempre só atende este computador; `--endereco 0.0.0.0` atende a rede. O `--caminho` diz por onde se chega a ele (pode vir mais de
 * uma vez); sem nenhum, ele diz os da rede em que o computador está. O e-mail é opcional: um `email.json` na pasta dos dados, com
 * `{"site": "https://…", "host": "smtp…", "porta": 465, "usuario": "…", "senha": "…", "remetente": "…"}`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { hostname, networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { CaminhoDoNo } from '@ekfrase/identidade';
import { lerOpcoesDeEmail, type OpcoesDeEmail } from './correio.ts';
import { caminhosDaRede } from './no.ts';
import { criarServidor } from './servidor.ts';

const { values: v } = parseArgs({
  options: {
    pasta: { type: 'string' },
    porta: { type: 'string', default: '4747' },
    endereco: { type: 'string', default: '127.0.0.1' },
    nome: { type: 'string', default: hostname() },
    caminho: { type: 'string', multiple: true, default: [] },
    'trocar-codigo': { type: 'boolean', default: false },
  },
});
if (!v.pasta) {
  console.error('Diga onde ficam os dados: --pasta <pasta>');
  process.exit(2);
}

const pasta = resolve(v.pasta);
let email: OpcoesDeEmail | undefined;
try {
  const arquivo = join(pasta, 'email.json');
  if (existsSync(arquivo)) email = lerOpcoesDeEmail(JSON.parse(readFileSync(arquivo, 'utf8')));
} catch (e) {
  console.error(`O e-mail não foi ligado. ${e instanceof Error ? e.message : String(e)}`);
  process.exit(2);
}

const ditos: CaminhoDoNo[] = [];
for (const c of v.caminho) {
  const u = URL.canParse(c) ? new URL(c) : null;
  if (!u || !/^https?:$/.test(u.protocol)) {
    console.error(`Este caminho não é um endereço da web: ${c}`);
    process.exit(2);
  }
  ditos.push({ tipo: 'http', rede: u.protocol === 'https:' ? 'internet' : 'local', url: `${u.origin}/` });
}
const caminhos = (): readonly CaminhoDoNo[] => (ditos.length > 0 ? ditos : caminhosDaRede(v.endereco, Number(v.porta), networkInterfaces()));

const servidor = criarServidor({ arquivo: join(pasta, 'ekfrase.db'), nome: v.nome, caminhos, ...(email ? { email } : {}) });
const codigo = v['trocar-codigo'] ? servidor.trocarCodigo() : servidor.codigo();
const onde = await servidor.ligar(Number(v.porta), v.endereco);
console.log(`Servidor Ekfrase em http://${onde.endereco}:${onde.porta}/api/v1/`);
console.log(`Código para criar conta: ${codigo}`);
console.log(email ? `E-mail ligado. Os links levam a ${email.site}` : 'Sem e-mail: quem esquecer a senha cria outra com o kit de recuperação.');

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sinal, () => void servidor.desligar().then(() => process.exit(0)));
}
