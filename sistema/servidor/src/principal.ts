// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Liga o servidor pela linha de comando:
 *
 *   node sistema/servidor/src/principal.ts --pasta <pasta dos dados> [--porta 4747] [--endereco 127.0.0.1] [--nome <nome>] [--trocar-codigo]
 *
 * O endereço de sempre só atende este computador.
 */
import { hostname } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { criarServidor } from './servidor.ts';

const { values: v } = parseArgs({
  options: {
    pasta: { type: 'string' },
    porta: { type: 'string', default: '4747' },
    endereco: { type: 'string', default: '127.0.0.1' },
    nome: { type: 'string', default: hostname() },
    'trocar-codigo': { type: 'boolean', default: false },
  },
});
if (!v.pasta) {
  console.error('Diga onde ficam os dados: --pasta <pasta>');
  process.exit(2);
}

const servidor = criarServidor({ arquivo: join(resolve(v.pasta), 'ekfrase.db'), nome: v.nome });
const codigo = v['trocar-codigo'] ? servidor.trocarCodigo() : servidor.codigo();
const onde = await servidor.ligar(Number(v.porta), v.endereco);
console.log(`Servidor Ekfrase em http://${onde.endereco}:${onde.porta}/api/v1/`);
console.log(`Código para criar conta: ${codigo}`);

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sinal, () => void servidor.desligar().then(() => process.exit(0)));
}
