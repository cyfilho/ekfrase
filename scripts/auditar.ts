// SPDX-License-Identifier: MPL-2.0
/**
 * `npm run auditar`: o `npm audit` nas quatro árvores de pacotes do repositório (a raiz, a casca do Writer, o Gravador e o Motor).
 * Falha com alerta ALTO ou CRÍTICO que não esteja na lista de exceções abaixo; os moderados e baixos só aparecem.
 * Lê só o `package-lock.json` (não precisa do `npm ci` nas pastas) e precisa de internet (pergunta ao registro do npm).
 *
 * Uma exceção diz a pasta, o pacote, por que não é risco para quem usa os apps e até quando vale. Passado o prazo, o
 * alerta volta a derrubar: alguém olha de novo se já dá para consertar. Exceção que não casa com nenhum alerta é avisada
 * (o conserto chegou; tirar daqui). Roda no CI do público (`.github/workflows/seguranca.yml`) em todo PR.
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { RAIZ } from './raiz.ts';

const PASTAS = ['.', 'sistema/writer-os/casca', 'sistema/writer-os/gravador', 'sistema/motor'];

interface Excecao {
  pasta: string;
  pacote: string;
  motivo: string;
  /** AAAA-MM-DD: depois disso, o alerta volta a derrubar. */
  revisarAte: string;
}

const EXCECOES: Excecao[] = [
  // O `tar` só chega pelo electron-builder (app-builder-lib e node-gyp), que abre os arquivos que ele mesmo baixa na hora
  // de gerar o instalador (os cabeçalhos do Electron, o NSIS). Não vai dentro do app. Toda a linha 7 tem alerta e o
  // electron-builder 26 exige a 7; a 8 só entra quando ele aceitar (19/12/2026).
  {
    pasta: 'sistema/writer-os/casca',
    pacote: 'tar',
    motivo: 'só o electron-builder usa, ao gerar o instalador',
    revisarAte: '2027-03-31',
  },
  {
    pasta: 'sistema/writer-os/gravador',
    pacote: 'tar',
    motivo: 'só o electron-builder usa, ao gerar o instalador',
    revisarAte: '2027-03-31',
  },
  {
    pasta: 'sistema/motor',
    pacote: 'tar',
    motivo: 'só o electron-builder usa, ao gerar o instalador (X12-5)',
    revisarAte: '2027-03-31',
  },
  // O `plist` (3.x) só chega pelo electron-builder (app-builder-lib, @electron/osx-sign e @electron/universal), para
  // pacotes de macOS (que nem montamos: só Windows e Linux), e não vai dentro do app; o conserto (5.0.1) pede que o
  // electron-builder suba de linha principal (22/12/2026).
  {
    pasta: 'sistema/writer-os/casca',
    pacote: 'plist',
    motivo: 'só o electron-builder usa (empacotamento macOS, que não usamos), fora do app',
    revisarAte: '2027-03-31',
  },
  {
    pasta: 'sistema/writer-os/gravador',
    pacote: 'plist',
    motivo: 'só o electron-builder usa (empacotamento macOS, que não usamos), fora do app',
    revisarAte: '2027-03-31',
  },
  {
    pasta: 'sistema/motor',
    pacote: 'plist',
    motivo: 'só o electron-builder usa (empacotamento macOS, que não usamos), fora do app',
    revisarAte: '2027-03-31',
  },
];

type Gravidade = 'info' | 'low' | 'moderate' | 'high' | 'critical';
interface Aviso {
  title: string;
  url: string;
  severity: Gravidade;
  range: string;
}
interface Vulnerabilidade {
  severity: Gravidade;
  via: (string | Aviso)[];
}

const GRAVES = new Set<Gravidade>(['high', 'critical']);
const hoje = new Date().toISOString().slice(0, 10);
let falhas = 0;
const usadas = new Set<Excecao>();

for (const pasta of PASTAS) {
  const r = spawnSync('npm', ['audit', '--json'], {
    cwd: join(RAIZ, pasta),
    encoding: 'utf8',
    shell: process.platform === 'win32',
    maxBuffer: 64 * 1024 * 1024,
  });
  let saida: { vulnerabilities?: Record<string, Vulnerabilidade>; error?: { summary?: string } };
  try {
    saida = JSON.parse(r.stdout) as typeof saida;
  } catch {
    console.error(`${pasta}: o npm audit não respondeu em JSON\n${r.stderr}`);
    falhas++;
    continue;
  }
  if (saida.error) {
    console.error(`${pasta}: o npm audit falhou (${saida.error.summary ?? 'sem detalhe'})`);
    falhas++;
    continue;
  }
  const outras: string[] = [];
  for (const [pacote, v] of Object.entries(saida.vulnerabilities ?? {})) {
    // Só conta onde o alerta mora; os pacotes que só dependem dele (via em texto) aparecem pelo dono do alerta.
    const avisos = v.via.filter((x): x is Aviso => typeof x !== 'string');
    if (avisos.length === 0) continue;
    const graves = avisos.filter((a) => GRAVES.has(a.severity));
    if (graves.length === 0) {
      outras.push(`${v.severity} ${pacote}`);
      continue;
    }
    const excecao = EXCECOES.find((e) => e.pasta === pasta && e.pacote === pacote);
    if (excecao && hoje <= excecao.revisarAte) {
      usadas.add(excecao);
      console.log(`${pasta}: ${pacote} (${graves.length} alerta(s) grave(s)) aceito até ${excecao.revisarAte}: ${excecao.motivo}`);
      continue;
    }
    falhas++;
    console.error(`${pasta}: ${pacote}${excecao ? ` (a exceção venceu em ${excecao.revisarAte})` : ''}`);
    for (const a of graves) console.error(`  ${a.severity}  ${a.title} (${a.range})  ${a.url}`);
  }
  if (outras.length) console.log(`${pasta}: abaixo de alto, só para saber: ${outras.join(', ')}`);
}

for (const e of EXCECOES) {
  if (!usadas.has(e)) console.log(`::notice::A exceção de ${e.pacote} em ${e.pasta} não casou com nenhum alerta: pode sair de scripts/auditar.ts.`);
}
console.log(falhas === 0 ? 'Auditoria dos pacotes: nada alto ou crítico fora das exceções' : `Auditoria dos pacotes: ${falhas} problema(s)`);
process.exit(falhas === 0 ? 0 : 1);
