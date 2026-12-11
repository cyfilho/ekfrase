// SPDX-License-Identifier: MPL-2.0

/**
 * O AVISO DE CHAVE NOVA, do lado de quem mantém a Ekfrase (docs/ATUALIZACOES.md §7; docs/protocolo/chaves/README.md).
 * Só mexe em `packages/atualizacoes/cadeia/` e em `packages/atualizacoes/src/cadeia.ts`; nunca vê uma chave secreta
 * (quem assina é o programa minisign, que pede a senha da chave de avisos).
 *
 *   node scripts/aviso-de-chave.ts novo --nova <chave.pub> --papeis lancamentos,avisos [--aposentar ID,ID]
 *        --motivo rotina|vazou --texto "o porquê" [--data AAAA-MM-DD]
 *       escreve o próximo aviso (`ekfrase-chave-NNNN.aviso.json`, com o SHA-256 do anterior) e diz o comando para
 *       assiná-lo com a chave que tem o papel `avisos` hoje.
 *   node scripts/aviso-de-chave.ts conferir
 *       confere a cadeia inteira (a gênese e todos os avisos, cada um com o `.minisig`), regrava o `src/cadeia.ts` e
 *       mostra a confiança do fim (as chaves e os papéis). Falhou: diz qual aviso e por quê, e não regrava nada.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { comentarioDoAviso, ErroAviso, RE_NOME_AVISO, juntarCadeia, lerChavePublica, lerConfianca, lerPastaDeAvisos, montarAviso, nomeDoAviso, sha256DoTexto, type MotivoDoAviso, type Papel } from '../packages/atualizacoes/src/index.ts';

const RAIZ = resolve(import.meta.dirname, '..');
const CADEIA = join(RAIZ, 'packages/atualizacoes/cadeia');
const GERADO = join(RAIZ, 'packages/atualizacoes/src/cadeia.ts');

const args = process.argv.slice(2);
const opcao = (nome: string): string | undefined => {
  const i = args.indexOf(`--${nome}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const sair = (msg: string): never => {
  console.error(msg);
  process.exit(1);
};

const genese = () => lerConfianca(JSON.parse(readFileSync(join(CADEIA, 'genese.json'), 'utf8')));
const lidos = () => lerPastaDeAvisos(CADEIA);
const semAssinatura = () => readdirSync(CADEIA).filter((f) => RE_NOME_AVISO.test(f) && !existsSync(join(CADEIA, `${f}.minisig`)));

function conferir(): void {
  const falta = semAssinatura();
  if (falta.length) sair(`Ainda sem a assinatura (.minisig): ${falta.join(', ')}. Assine ou apague antes.`);
  const avisos = lidos();
  let c;
  try {
    c = juntarCadeia(genese(), [avisos]).confianca;
  } catch (e) {
    if (e instanceof ErroAviso) sair(`A cadeia não fecha no aviso ${e.n}: ${e.motivo} (${e.message}). Nada foi regravado.`);
    throw e;
  }
  if (c.n !== avisos.length) sair(`A pasta tem ${avisos.length} avisos, mas a cadeia só chega ao ${c.n} (falta a assinatura ou um número no meio).`);
  const corpo = avisos.map((a) => `  {\n    n: ${a.n},\n    texto: ${JSON.stringify(a.texto)},\n    minisig: ${JSON.stringify(a.minisig)},\n  },\n`).join('');
  const comentario = avisos.length ? `${avisos.length} aviso(s); a confiança do fim: ${c.chaves.map((k) => `${k.id} (${k.papeis.join(', ')})`).join('; ')}.` : 'Nenhum até agora: a chave 2B28FD813F9BFCDC (a gênese) vale sozinha.';
  writeFileSync(
    GERADO,
    `// SPDX-License-Identifier: MPL-2.0

/**
 * GERADO pelo \`node scripts/aviso-de-chave.ts conferir\` a partir de \`packages/atualizacoes/cadeia/\` (o
 * \`tests/chaves.test.ts\` confere que é igual): não editar à mão. Os avisos de chave nova que vêm dentro dos apps, em
 * ordem (docs/protocolo/chaves/README.md §6). ${comentario}
 */
import type { AvisoAssinado } from './aviso.ts';

export const AVISOS_DE_FABRICA: readonly AvisoAssinado[] = [${corpo ? `\n${corpo}` : ''}];
`,
  );
  console.log(`A cadeia fecha: ${c.n} aviso(s). A confiança do fim:`);
  for (const k of c.chaves) console.log(`  ${k.id}  ${k.papeis.join(', ')}`);
  console.log('Regravado: packages/atualizacoes/src/cadeia.ts.');
  if (avisos.length) console.log(`Lembre (docs/ATUALIZACOES.md §7): a CHAVE_EKFRASE de packages/atualizacoes/src/chave.ts e o sistema/writer-os/imagem/minisign.pub passam a ser a chave de lançamentos nova; o segredo EKFRASE_MINISIGN_CHAVE do público também.`);
}

function novo(): void {
  const pub = opcao('nova') ?? sair('Falta --nova <arquivo .pub da chave nova>.');
  const papeis = (opcao('papeis') ?? sair('Falta --papeis (lancamentos, avisos ou os dois, separados por vírgula).')).split(',').map((p) => p.trim()) as Papel[];
  const motivo = (opcao('motivo') ?? sair('Falta --motivo rotina|vazou.')) as MotivoDoAviso;
  const texto = opcao('texto') ?? sair('Falta --texto "o porquê".');
  const data = opcao('data') ?? new Date().toISOString().slice(0, 10);
  const aposentar = (opcao('aposentar') ?? '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
  const nova = lerChavePublica(readFileSync(pub, 'utf8'));
  const falta = semAssinatura();
  if (falta.length) sair(`O ${falta[0]} ainda não foi assinado: assine-o (ou apague-o) antes de fazer outro.`);
  const linha = readFileSync(pub, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('untrusted comment:'))[0]!;
  const avisos = lidos();
  let c;
  try {
    c = juntarCadeia(genese(), [avisos]).confianca;
  } catch (e) {
    if (e instanceof ErroAviso) sair(`A cadeia de agora não fecha no aviso ${e.n} (${e.motivo}): confira antes (node scripts/aviso-de-chave.ts conferir).`);
    throw e;
  }
  if (c.n !== avisos.length) sair(`O aviso ${c.n + 1} ainda não foi assinado: assine-o (ou apague-o) antes de fazer outro.`);
  const n = c.n + 1;
  const anterior = n === 1 ? null : sha256DoTexto(avisos[avisos.length - 1]!.texto);
  let t: string;
  try {
    t = montarAviso({ n, anterior, data, motivo, texto, nova: { id: nova.id, chave: linha, papeis }, aposentar });
  } catch (e) {
    sair(`O aviso não fica no formato: ${(e as Error).message}`);
    return;
  }
  const arquivo = join(CADEIA, nomeDoAviso(n));
  writeFileSync(arquivo, t);
  const quem = c.chaves.filter((k) => k.papeis.includes('avisos')).map((k) => k.id);
  console.log(`Escrito: packages/atualizacoes/cadeia/${nomeDoAviso(n)}\n`);
  console.log(`Agora assine com a chave de avisos de hoje (${quem.join(' ou ')}); o minisign pede a senha dela:`);
  console.log(`  minisign -S -s <chave-de-avisos.key> -m "${arquivo}" -t "${comentarioDoAviso(n)}"`);
  console.log(`\nDepois: node scripts/aviso-de-chave.ts conferir`);
}

if (args[0] === 'novo') novo();
else if (args[0] === 'conferir') conferir();
else sair('Uso: node scripts/aviso-de-chave.ts novo --nova <chave.pub> --papeis <papéis> [--aposentar <ids>] --motivo rotina|vazou --texto "<porquê>" [--data AAAA-MM-DD]  |  conferir');
