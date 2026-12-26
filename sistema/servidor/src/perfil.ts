// SPDX-License-Identifier: AGPL-3.0-or-later

/** O personagem e a foto de cada pessoa (`avatar`). Só a própria pessoa lê e muda. As listas são as do `Perfil.php` da ponte. */
import { Recusa, type Corpo } from './http.ts';
import { exigirConta, type Pedido } from './pedido.ts';

const CORES = ['pele', 'cabelo', 'roupa', 'calca', 'capa'];
const ESCOLHAS: Readonly<Record<string, readonly string[]>> = {
  penteado: ['curto', 'longo', 'coque', 'cacheado', 'raspado'],
  chapeu: ['nenhum', 'capuz', 'bruxo', 'boina'],
  traje: ['tunica', 'vestido'],
};
const MARCAS = ['barba', 'oculos'];
const FOTO_BYTES = 300 * 1024;
const LADO_MINIMO = 16;
const LADO_MAXIMO = 512;

/** Só os campos conhecidos, com valores válidos. O que não vale sai. */
function limpar(a: Corpo): Corpo {
  const limpo: Record<string, unknown> = {};
  const valor = (campo: string): unknown => (Object.hasOwn(a, campo) ? a[campo] : null);
  for (const campo of CORES) {
    const v = valor(campo);
    if (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) limpo[campo] = v.toLowerCase();
  }
  for (const [campo, opcoes] of Object.entries(ESCOLHAS)) {
    const v = valor(campo);
    if (typeof v === 'string' && opcoes.includes(v)) limpo[campo] = v;
  }
  for (const campo of MARCAS) if (valor(campo) !== null) limpo[campo] = Boolean(valor(campo));
  return limpo;
}

type Lados = readonly [largura: number, altura: number];

function ladosDoJpeg(b: Buffer): Lados | null {
  let i = 2;
  while (i + 9 <= b.length && b[i] === 0xff) {
    const marca = b[i + 1]!;
    if (marca === 0xff) {
      i++; // um byte de enchimento
      continue;
    }
    // os quadros (SOF): C0 a CF, menos as tabelas C4, C8 e CC
    if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

function ladosDoWebp(b: Buffer): Lados | null {
  if (b.length < 30) return null;
  const parte = b.toString('latin1', 12, 16);
  if (parte === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  if (parte === 'VP8L' && b[20] === 0x2f) {
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  if (parte === 'VP8 ' && b.readUIntBE(23, 3) === 0x9d012a) return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  return null;
}

/** O tamanho que o cabeçalho da imagem diz, ou `null` se os bytes não são deste tipo. */
function ladosDaImagem(tipo: string, b: Buffer): Lados | null {
  const comeco = b.toString('latin1', 0, 12);
  if (tipo === 'png') return comeco.startsWith('\x89PNG\r\n\x1a\n') && b.length >= 24 && b.toString('latin1', 12, 16) === 'IHDR' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null;
  if (tipo === 'jpeg') return comeco.startsWith('\xff\xd8\xff') ? ladosDoJpeg(b) : null;
  return comeco.startsWith('RIFF') && comeco.endsWith('WEBP') ? ladosDoWebp(b) : null;
}

/** A foto chega já reduzida pelo navegador, como endereço `data:`. Aqui se confere que é mesmo uma imagem, e pequena. */
function lerFoto(v: unknown): string {
  const m = typeof v === 'string' ? /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(v) : null;
  if (!m) throw new Recusa('imagem');
  const bytes = Buffer.from(m[2]!, 'base64');
  if (bytes.length > FOTO_BYTES) throw new Recusa('grande', 413);
  const lados = ladosDaImagem(m[1]!, bytes);
  if (!lados || lados.some((l) => l < LADO_MINIMO || l > LADO_MAXIMO)) throw new Recusa('imagem');
  return m[0];
}

function guardado({ b }: Pedido, conta: number): { readonly avatar: string | null; readonly foto: string | null } {
  const l = b.linha('SELECT avatar, foto FROM perfis WHERE conta_id = ?', conta);
  return { avatar: (l?.['avatar'] ?? null) as string | null, foto: (l?.['foto'] ?? null) as string | null };
}

const paraFora = (avatar: string | null, foto: string | null): Corpo => ({ avatar: avatar === null ? null : JSON.parse(avatar), foto });

/** GET avatar. */
export function ver(p: Pedido): Corpo {
  const { avatar, foto } = guardado(p, exigirConta(p));
  return paraFora(avatar, foto);
}

/** POST avatar {avatar?, foto?}: grava o que vier. `foto: null` tira a foto; sem o campo, ela fica como está. */
export function salvar(p: Pedido): Corpo {
  const conta = exigirConta(p);
  const { corpo } = p;
  let { avatar, foto } = guardado(p, conta);
  if (Object.hasOwn(corpo, 'avatar')) {
    const a = corpo['avatar'];
    avatar = typeof a === 'object' && a !== null ? JSON.stringify(limpar(a as Corpo)) : null;
  }
  if (Object.hasOwn(corpo, 'foto')) foto = corpo['foto'] === null ? null : lerFoto(corpo['foto']);
  p.b.executar(
    `INSERT INTO perfis (conta_id, avatar, foto) VALUES (?, ?, ?)
     ON CONFLICT (conta_id) DO UPDATE SET avatar = excluded.avatar, foto = excluded.foto, atualizado_em = datetime('now')`,
    conta,
    avatar,
    foto,
  );
  return paraFora(avatar, foto);
}
