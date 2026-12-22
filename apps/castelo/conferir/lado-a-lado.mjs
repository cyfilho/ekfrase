// SPDX-License-Identifier: MPL-2.0

/**
 * A peça da arte AO LADO da referência, na mesma altura (A2-2 a A2-5: "Como comparar" no COMECAR.md).
 * Desenha a peça sozinha pelo código do castelo (no Vite que já está rodando), recorta o que foi pintado,
 * amplia por um número inteiro (pixel nítido) e põe a referência do lado, do mesmo tamanho; de dia e de noite.
 * A referência só passa pela página (vai embutida num roteiro temporário): nunca entra no Git.
 *
 * Uso (com `npm run castelo` rodando):
 *   node apps/castelo/conferir/lado-a-lado.mjs <peça> <referência.png> <pasta> [--recorte=x,y,w,h] [--url=…]
 * Peças:
 *   castelo-fora              o castelo da logo dos terrenos (`castelo-fora.ts`), sem o chão
 *   mapa                      o desenho do mapa dos terrenos (`mapa-arte.ts`, A2-6c), com as cores das áreas
 *   mapa-dentro               a planta do castelo por dentro (`mapa-dentro.ts`), com os dados de `lugares.json`
 *   cena=<id>@x,y,w,h         um pedaço de uma cena, em ladrilhos (ex.: cena=castelo@0,0,40,12)
 *   pessoa=<ROUPA>            a folha de uma pessoa de `pessoas.ts` (ex.: pessoa=VIAJANTE, pessoa=ZELADOR): 4 fileiras
 *                             (baixo, cima, esquerda, direita, a ordem das referências) × 6 quadros, com a sombra
 *   sentado=<ROUPA>           X7-4: em cima, a pessoa em pé (baixo, cima, esquerda, direita) e sentada (as mesmas 4
 *                             direções, parada e respirando); embaixo, ela sentada nos assentos de verdade (`assentosDe`):
 *                             a carteira e o banco da sala do Notas, os bancos de lado e de frente da praça, o de pedra
 *                             dos jardins, o de veludo do Grande Hall e a mesa de leitura da Biblioteca (com o encosto)
 *   entrada[=<largura>[x<altura>]][@x,y,w,h]
 *                             a imagem do alto de ekfrase.com (`entrada.ts`, PI-1; no Desktop, D3, com a altura da
 *                             janela) em pixels de arte (padrão 480 × 208; 180 = o que o celular de 360 px mostra;
 *                             `@x,y,w,h` recorta uma peça dela, como o caminho ou a vegetação), no instante `--quadro`
 * `--recorte` (pixels da referência) recorta a referência antes de pôr ao lado. `--quadro=<segundos>` escolhe o
 * instante das chamas e da água (C2; sem ele, o quadro parado).
 * Saem `<pasta>/<nome>-dia.png` e `<nome>-noite.png` (código à esquerda, referência à direita).
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opc = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const [peca, ref, pasta] = args.filter((a) => !a.startsWith('--'));
if (!peca || !ref || !pasta) {
  console.error('uso: node apps/castelo/conferir/lado-a-lado.mjs <peça> <referência.png> <pasta> [--recorte=x,y,w,h] [--url=…]');
  process.exit(2);
}
const url = opc.url ?? 'http://127.0.0.1:5300/';
const recorte = opc.recorte ? opc.recorte.split(',').map(Number) : null;
const nome = peca.replace(/[^a-z0-9-]+/gi, '-');
const dados = `data:image/png;base64,${readFileSync(ref).toString('base64')}`;

// o que roda na página: desenha a peça, recorta o pintado, amplia e monta a imagem lado a lado
const pagina = `(async () => {
  const pix = await import('/src/pixels.ts');
  const arte = await import('/src/arte.ts');
  const central = await import('/src/central.ts');
  const mundo = await import('/src/mundo.ts');
  const fora = await import('/src/castelo-fora.ts');
  const pessoas = await import('/src/pessoas.ts');
  const mapa = await import('/src/mapa-arte.ts');
  const dentro = await import('/src/mapa-dentro.ts');
  const fogo = await import('/src/fogo.ts');
  const entrada = await import('/src/entrada.ts');
  const QUADRO = ${Number(opc.quadro ?? 0)};
  const PECA = ${JSON.stringify(peca)};
  const RECORTE = ${JSON.stringify(recorte)};
  const img = new Image();
  img.src = ${JSON.stringify(dados)};
  await img.decode();
  const desenhar = (noite) => {
    if (PECA === 'castelo-fora') {
      const o = central.CENAS_CENTRAIS.patio.objetos.find((x) => x.tipo === 'castelo');
      const p = { chao: new pix.Buf(16, 16, noite, 1), noite, luar: 1, sprites: [] };
      fora.casteloFora(p, o);
      return p.sprites[0].buf.tela();
    }
    if (PECA === 'mapa') {
      const cores = { castelo: '#d9a441', retratos: '#8a6aa8', ...Object.fromEntries(central.AREAS.map((a) => [a.onde, a.estandarte])) };
      return mapa.desenharMapa(cores).tela();
    }
    if (PECA === 'mapa-dentro') {
      // a planta do castelo por dentro, com os dados de verdade (as áreas, os apps e os retratos)
      const app = (id) => ({ id, cor: central.corDoApp(id), aberta: central.estadoDoApp(id) === 'aberta' });
      const dados = { areas: central.AREAS.map((a) => ({ id: a.id, onde: a.onde, cor: a.estandarte, aberta: a.estado === 'aberta', apps: a.apps.map(app) })), retratos: central.APPS_DO_CASTELO.map(app) };
      return dentro.desenharPlanta(dentro.montarPlanta(dados)).tela();
    }
    const ent = PECA.match(/^entrada(?:=([0-9]+)(?:x([0-9]+))?)?(?:@([0-9,]+))?$/);
    if (ent) {
      // a entrada inteira (o céu, o fundo, a água da fonte, a frente e as luzes) no instante QUADRO, ou um recorte dela
      const q = entrada.montarEntrada(noite, Number(ent[1] ?? 480), ent[2] ? Number(ent[2]) : undefined);
      const t = document.createElement('canvas');
      t.width = q.w;
      t.height = q.h;
      q.desenhar(t.getContext('2d'), QUADRO);
      if (!ent[3]) return t;
      const [cx, cy, cw, ch] = ent[3].split(',').map(Number);
      const p = document.createElement('canvas');
      p.width = cw;
      p.height = ch;
      p.getContext('2d').drawImage(t, cx, cy, cw, ch, 0, 0, cw, ch);
      return p;
    }
    const pessoa = PECA.match(/^pessoa=([A-Z]+)$/)?.[1];
    if (pessoa) {
      // a folha como a da referência: 4 fileiras (baixo, cima, esquerda, direita) × 6 quadros, com a sombra no chão
      const roupa = pessoas[pessoa];
      if (!roupa) throw new Error('roupa desconhecida: ' + pessoa);
      const q = pessoas.quadros(roupa, noite, 1);
      const sombra = pessoas.sombraDaPessoa(noite);
      const CW = 38, CH = 56;
      const t = document.createElement('canvas');
      t.width = CW * 6;
      t.height = CH * 4;
      const g = t.getContext('2d');
      g.fillStyle = noite ? '#1d2230' : '#f6f5f0';
      g.fillRect(0, 0, t.width, t.height);
      [0, 3, 1, 2].forEach((d, fila) => {
        for (let k = 0; k < 6; k++) {
          const x = k * CW + 3, y = fila * CH + 4;
          g.drawImage(sombra, x + pessoas.PE_X - sombra.width / 2, y + pessoas.PE_Y - sombra.height / 2);
          g.drawImage(q[d][k], x, y);
        }
      });
      return t;
    }
    const sentado = PECA.match(/^sentado=([A-Z]+)$/)?.[1];
    if (sentado) {
      const roupa = pessoas[sentado];
      if (!roupa) throw new Error('roupa desconhecida: ' + sentado);
      const luarDe = (id) => (id === 'patio' ? 1 : 0.62);
      const sombra = pessoas.sombraDaPessoa(noite);
      const CW = 38, CH = 56;
      // em cima: em pé (4) | sentada parada (4) | sentada respirando (4)
      const pe = pessoas.quadros(roupa, noite, 1);
      const se = pessoas.quadrosSentado(roupa, noite, 1);
      const folha = [...[0, 3, 1, 2].map((d) => pe[d][0]), ...[0, 3, 1, 2].map((d) => se[d][0]), ...[0, 3, 1, 2].map((d) => se[d][1])];
      // embaixo: os assentos de verdade (cena, objeto, quantos ladrilhos em volta)
      const EXEMPLOS = [['notas', 'carteira-3'], ['notas', 'banco-1'], ['patio', 'banco-lado-0'], ['patio', 'banco-lado-1'], ['patio', 'banco-faixa-0'], ['patio', 'banco-arvore-oeste'], ['castelo', 'banco-1'], ['castelo-retratos', 'banco-2'], ['biblioteca', 'escrivaninha-1']];
      const PW = 80, PH = 72;
      const t = document.createElement('canvas');
      t.width = Math.max(CW * 12, PW * 5);
      t.height = CH + 8 + PH * 2;
      const g = t.getContext('2d');
      g.fillStyle = noite ? '#1d2230' : '#f6f5f0';
      g.fillRect(0, 0, t.width, t.height);
      folha.forEach((q, k) => {
        const x = k * CW + 3, y = 4;
        g.drawImage(sombra, x + pessoas.PE_X - sombra.width / 2, y + pessoas.PE_Y - sombra.height / 2);
        g.drawImage(q, x, y);
      });
      const cenarios = {};
      EXEMPLOS.forEach(([id, obj], i) => {
        const cena = mundo.CENAS[id] ?? central.CENAS_CENTRAIS[id];
        const o = cena?.objetos.find((x) => x.id === obj);
        if (!o) throw new Error('assento não achado: ' + id + ' ' + obj);
        const a = mundo.assentosDe(cena, o)[0];
        if (!a) throw new Error('sem lugar livre: ' + id + ' ' + obj);
        const c = (cenarios[id] ??= arte.desenharCenario(cena, noite));
        const q = pessoas.quadrosSentado(roupa, noite, luarDe(id))[a.dir][0];
        const bx = (i % 5) * PW, by = CH + 8 + Math.floor(i / 5) * PH;
        g.save();
        g.beginPath();
        g.rect(bx, by, PW, PH);
        g.clip();
        g.translate(Math.round(bx + PW / 2 - a.x), Math.round(by + PH * 0.62 - a.y));
        g.drawImage(c.chao, 0, 0);
        fogo.desenharChamas(g, c.fogo, 0, 0, QUADRO);
        let pos = false;
        const eu = () => {
          g.drawImage(sombra, Math.round(a.x - sombra.width / 2), Math.round(a.y - sombra.height / 2));
          g.drawImage(q, a.x - pessoas.PE_X, a.y - pessoas.PE_Y);
          if (a.frente) {
            const f = c.figuras.filter((f) => f.base <= a.base && f.x <= a.frente.x && f.y <= a.frente.y && f.x + f.w >= a.frente.x + a.frente.w && f.y + f.h >= a.frente.y + a.frente.h).sort((x, y) => y.base - x.base)[0];
            if (f) {
              g.save();
              g.beginPath();
              g.rect(a.frente.x, a.frente.y, a.frente.w, a.frente.h);
              g.clip();
              g.drawImage(f.img, f.x, f.y);
              g.restore();
            }
          }
        };
        for (const f of c.figuras) {
          if (!pos && f.base > a.base) {
            eu();
            pos = true;
          }
          g.drawImage(f.img, f.x, f.y);
          f.anim?.(g, QUADRO);
        }
        if (!pos) eu();
        g.restore();
        g.strokeStyle = noite ? '#3a4058' : '#cfc8b8';
        g.strokeRect(bx + 0.5, by + 0.5, PW - 1, PH - 1);
      });
      return t;
    }
    const [, id, r] = PECA.match(/^cena=([^@]+)@(.+)$/) ?? [];
    if (!id) throw new Error('peça desconhecida: ' + PECA);
    const [x, y, w, h] = r.split(',').map(Number);
    const cena = central.CENAS_CENTRAIS[id] ?? mundo.CENAS[id];
    const c = arte.desenharCenario(cena, noite);
    const t = document.createElement('canvas');
    t.width = w * 16;
    t.height = h * 16;
    const g = t.getContext('2d');
    g.translate(-x * 16, -y * 16);
    g.drawImage(c.chao, 0, 0);
    // as chamas e a água num quadro só (o tempo QUADRO, em segundos; 0 = o quadro parado de quem pede menos movimento)
    fogo.desenharChamas(g, c.fogo, 0, 0, QUADRO);
    for (const f of c.figuras) {
      g.drawImage(f.img, f.x, f.y);
      f.anim?.(g, QUADRO);
    }
    return t;
  };
  const aparar = (c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
  };
  window.__lado = (noite) => {
    const c = desenhar(noite);
    const [ax, ay, aw, ah] = aparar(c);
    const k = Math.max(1, Math.floor(900 / ah));
    const [rx, ry, rw, rh] = RECORTE ?? [0, 0, img.width, img.height];
    const H = ah * k;
    const RW = Math.round((rw * H) / rh);
    const out = document.createElement('canvas');
    out.width = aw * k + 24 + RW + 32;
    out.height = H + 40;
    const g = out.getContext('2d');
    g.fillStyle = '#111';
    g.fillRect(0, 0, out.width, out.height);
    g.imageSmoothingEnabled = false;
    g.drawImage(c, ax, ay, aw, ah, 16, 28, aw * k, H);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, rx, ry, rw, rh, 16 + aw * k + 24, 28, RW, H);
    g.font = 'bold 15px sans-serif';
    g.fillStyle = '#ffd47a';
    g.fillText('código (' + aw + ' × ' + ah + ' px de arte, × ' + k + ')' + (noite ? ' — noite' : ''), 16, 19);
    g.fillText('referência', 16 + aw * k + 24, 19);
    return out.toDataURL('image/png');
  };
  return 'pronto';
})()`;

const tmp = mkdtempSync(join(tmpdir(), 'ekfrase-lado-'));
const roteiro = join(tmp, 'passos.json');
writeFileSync(
  roteiro,
  JSON.stringify([
    { label: 'montar', js: pagina },
    { png: `${nome}-dia.png`, js: 'window.__lado(false)' },
    { png: `${nome}-noite.png`, js: 'window.__lado(true)' },
  ]),
);
const raiz = resolve(import.meta.dirname, '../../..');
const r = spawnSync(process.execPath, [join(raiz, 'scripts/browser-check.mjs'), url, resolve(pasta), roteiro], { stdio: 'inherit' });
process.exit(r.status ?? 1);
