// SPDX-License-Identifier: MPL-2.0

/**
 * Os objetos com altura (passam na frente ou atrás das pessoas): árvores, pinheiros, torres, torreões,
 * postes, poço, cercas e enfeites do pátio (o chafariz, o lampião e os bancos da praça são do `praca.ts`). Cada um é desenhado num quadro próprio, ganha
 * contorno e projeta sombra no chão (luz de cima à esquerda). `base` é a linha do pé: quem tem o pé
 * mais abaixo é desenhado por cima.
 */
import { C, tonDe, type Rampa } from './cores';
import { T } from './chao';
import { TORRES, type Objeto } from './mundo';
import { Buf, h, luz, mistura, rampa, rgb, ruido, type RGB } from './pixels';

/** Desenho que muda a cada quadro (a água do chafariz), por cima do sprite, em pixels de arte da cena. */
export type Animacao = (c: CanvasRenderingContext2D, segundos: number) => void;

export interface Sprite {
  /** Canto de cima à esquerda, em pixels de arte da cena. */
  x: number;
  y: number;
  /** A linha do pé (ordem de desenho). */
  base: number;
  buf: Buf;
  /** Desenhado logo depois do sprite, a cada quadro (FB-0011). */
  anim?: Animacao;
}

export interface Pincel {
  chao: Buf;
  noite: boolean;
  /** Peso do luar à noite (1 lá fora, menos dentro de casa). */
  luar: number;
  sprites: Sprite[];
}

function novo(p: Pincel, w: number, hh: number): Buf {
  return new Buf(w, hh, p.noite, p.luar);
}

function por(p: Pincel, b: Buf, x: number, y: number, base: number, contorno: RGB | null = C.tinta): void {
  if (contorno) b.contorno(contorno);
  p.sprites.push({ x, y, base, buf: b });
}

// ---------- árvores ----------

const L3 = [-0.55, -0.68, 0.48] as const;

/** Árvore de copa redonda feita de tufos, com luz e sombra em cada tufo. `R` = raio da copa. */
export function arvore(p: Pincel, cx: number, base: number, R: number, s: number, folha?: Rampa): void {
  const tronco = Math.round(R * 0.55) + 4;
  const w = Math.ceil(R * 2 + 8);
  const hh = Math.ceil(R * 2 + tronco + 6);
  const b = novo(p, w, hh);
  const ox = w / 2;
  const oy = R + 3;
  const yb = hh - 2;
  const verde = folha ?? C.folha[Math.floor(h(s, 1, 200) * C.folha.length)]!;
  // tronco com raízes
  for (let y = Math.floor(oy); y <= yb; y++) {
    const t = (y - oy) / (yb - oy);
    const meia = 1.6 + t * 1.2 + (y > yb - 3 ? (y - (yb - 3)) * 1.3 : 0);
    for (let x = Math.floor(ox - meia); x <= Math.ceil(ox + meia); x++) {
      const f = (x - (ox - meia)) / (2 * meia);
      const casca = h(x, y >> 1, s + 3) > 0.8 ? -0.8 : 0;
      b.px(x, y, tonDe(C.tronco, 3.2 - f * 3 + casca));
    }
  }
  // tufos: um no alto e um anel em volta
  const n = 7 + Math.floor(h(s, 2, 201) * 4);
  const tufos: { x: number; y: number; r: number }[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + h(s, k, 202) * 0.7;
    const d = R * (0.42 + h(s, k, 203) * 0.2);
    tufos.push({ x: ox + Math.cos(a) * d, y: oy + Math.sin(a) * d * 0.85, r: R * (0.48 + h(s, k, 204) * 0.14) });
  }
  tufos.push({ x: ox - R * 0.12, y: oy - R * 0.18, r: R * 0.62 });
  tufos.sort((a, c) => c.y - a.y); // da frente (mais baixo) para trás
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      for (const t of tufos) {
        const dx = (x + 0.5 - t.x) / t.r;
        const dy = (y + 0.5 - t.y) / t.r;
        const d2 = dx * dx + dy * dy;
        const rr = 0.86 + ruido(x + s * 13, y, 2.4, s + 4) * 0.3;
        if (d2 > rr * rr) continue;
        const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, d2)));
        let v = dx * L3[0] + dy * L3[1] + nz * L3[2];
        v += (ruido(x + s * 7, y, 2.2, s + 5) - 0.5) * 0.7;
        v -= ((y - oy) / R) * 0.25;
        b.px(x, y, tonDe(verde, 2 + v * 2.4));
        break;
      }
    }
  }
  // folhinhas de brilho no alto à esquerda
  for (let k = 0; k < R; k++) {
    const x = Math.floor(ox - R * 0.6 + h(s, k, 205) * R);
    const y = Math.floor(oy - R * 0.75 + h(s, k, 206) * R * 0.7);
    if (b.opaco(x, y) && b.opaco(x + 1, y)) b.px(x, y, verde[4]!);
  }
  por(p, b, Math.round(cx - ox), Math.round(base - yb), base, C.tintaVerde);
  p.chao.sombra(cx + R * 0.35, base - 1, R * 0.95, R * 0.42, 0.3);
}

/** Pinheiro: andares de galhos pontudos, claro à esquerda, escuro embaixo de cada andar. */
export function pinheiro(p: Pincel, cx: number, base: number, alt: number, s: number): void {
  const larg = Math.round(alt * 0.62);
  const w = larg + 6;
  const hh = alt + 8;
  const b = novo(p, w, hh);
  const ox = w / 2;
  const yb = hh - 2;
  b.ret(Math.floor(ox) - 1, yb - 6, 3, 7, C.tronco[1]!);
  b.px(Math.floor(ox) - 1, yb - 6, C.tronco[3]!);
  const andares = 4 + Math.floor(h(s, 0, 210) * 2);
  const topo = 1;
  const fim = yb - 5;
  for (let k = 0; k < andares; k++) {
    const y0 = topo + ((fim - topo) * k) / (andares + 0.6);
    const y1 = topo + ((fim - topo) * (k + 1.6)) / (andares + 0.6);
    const meiaMax = (larg / 2) * (0.38 + (0.62 * (k + 1)) / andares);
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
      const t = (y - y0) / (y1 - y0);
      const serra = (Math.floor(y) % 3) * 0.6;
      const meia = meiaMax * t + (t > 0.7 ? serra : 0);
      for (let x = Math.floor(ox - meia); x <= Math.ceil(ox + meia); x++) {
        const f = (x - ox) / Math.max(1, meia);
        let v = 2.3 - f * 1.4 - t * 0.9 + (h(x, y, s + 6) - 0.5) * 0.6;
        if (t > 0.88) v -= 0.8;
        b.px(x, y, tonDe(C.pinho, v));
      }
    }
  }
  por(p, b, Math.round(cx - ox), Math.round(base - yb), base, C.tintaVerde);
  p.chao.sombra(cx + larg * 0.3, base - 1, larg * 0.6, larg * 0.28, 0.3);
}

export function arbusto(p: Pincel, cx: number, base: number, s: number): void {
  const w = 20;
  const hh = 16;
  const b = novo(p, w, hh);
  const verde = C.folha[Math.floor(h(s, 3, 220) * C.folha.length)]!;
  const tufos = [{ x: 7, y: 9, r: 6 }, { x: 13, y: 9, r: 5.5 }, { x: 10, y: 6, r: 6 }];
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      for (const t of tufos) {
        const dx = (x + 0.5 - t.x) / t.r;
        const dy = (y + 0.5 - t.y) / t.r;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.9 + ruido(x + s, y, 2, s) * 0.25) continue;
        const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, d2)));
        const v = dx * L3[0] + dy * L3[1] + nz * L3[2] + (ruido(x + s, y, 2, s + 1) - 0.5) * 0.6;
        b.px(x, y, tonDe(verde, 2 + v * 2.2));
        break;
      }
    }
  }
  if (h(s, 4, 221) > 0.5) for (let k = 0; k < 4; k++) b.px(5 + Math.floor(h(s, k, 222) * 10), 5 + Math.floor(h(s, k, 223) * 7), C.flores[h(s, 5, 224) > 0.5 ? 5 : 0]!);
  por(p, b, Math.round(cx - w / 2), base - hh + 1, base, C.tintaVerde);
  p.chao.sombra(cx + 3, base - 1, 9, 3.5, 0.28);
}

// ---------- cerca ----------

export function cerca(p: Pincel, tx: number, ty: number, viz: (dx: number, dy: number) => boolean): void {
  const b = novo(p, T + 2, T + 12);
  const ox = 1;
  const yb = T + 10; // pé do mourão
  const mx = ox + 7;
  const madeira = (x: number, y: number, w: number, hh: number, claro: boolean) => {
    for (let yy = 0; yy < hh; yy++) for (let xx = 0; xx < w; xx++) b.px(x + xx, y + yy, tonDe(C.madeira, (claro ? 3 : 2) - (yy === hh - 1 ? 1.2 : 0) + (xx === 0 ? 0.6 : 0)));
  };
  // travessas horizontais até a borda do ladrilho
  for (const ry of [yb - 11, yb - 6]) {
    if (viz(-1, 0)) madeira(ox, ry, 8, 2, true);
    if (viz(1, 0)) madeira(mx, ry, 9, 2, true);
  }
  // travessas verticais (cerca que desce): tábua fina ao lado do mourão
  if (viz(0, 1)) madeira(mx, yb - 10, 2, T + 6, false);
  if (viz(0, -1)) madeira(mx, yb - 10 - T + 6, 2, T - 4, false);
  // mourão
  madeira(mx - 1, yb - 14, 3, 15, false);
  b.px(mx - 1, yb - 14, C.madeira[4]!);
  por(p, b, tx * T - ox, ty * T + T - yb - 2, ty * T + T - 1);
  p.chao.sombra(tx * T + 10, ty * T + T - 3, 6, 2, 0.2);
}

// ---------- torre ----------

/**
 * Uma torre do castelo (3 × 3 ladrilhos de pé, desenho bem mais largo e alto). Aberta: telhado, janelas
 * em andares, frisos, porta, bandeira e um detalhe próprio de cada app. Em obras: meia altura, andaimes,
 * guindaste e o esqueleto de madeira do telhado que ela vai ter.
 */
export function torre(p: Pincel, o: Objeto): void {
  const s = [...o.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) & 0xffff;
  const W = 112;
  const H = 214;
  const b = novo(p, W, H);
  const cx = W / 2;
  const yb = H - 3;
  const obras = o.estado === 'obras';
  const redonda = o.forma !== 'quadrada';
  const rx = redonda ? 28 : 26;
  const altCorpo = obras ? 48 + Math.floor(h(s, 0, 230) * 26) : redonda ? 104 : 96;
  const yt = yb - altCorpo;
  const telha = rampa(o.telhado ?? '#7a3b2e', 1.1);
  const band = rgb(o.bandeira ?? '#d9a441');
  const noite = p.noite;
  const frisos = [yb - 40, yb - 74];

  // corpo de pedra: blocos desencontrados, luz à esquerda; frisos salientes entre os andares
  const pedraTorre = (y: number, u: number, luzF: number): RGB => {
    const fila = Math.floor((yb - y) / 6);
    const off = fila & 1 ? 0.5 : 0;
    const blocos = redonda ? 7 : 6;
    const bloco = Math.floor(u * blocos + off);
    const iy = (yb - y) % 6;
    const ju = ((u * blocos + off) % 1) < 0.045 / Math.max(0.3, luzF + 0.3);
    let v = 0.8 + luzF * 3.8 + h(bloco, fila, s + 1) * 0.9 - 0.45;
    if (iy === 5) v += 0.45;
    if (iy === 0 || ju) v = Math.min(v, 1.2) - 0.5;
    if (y > yb - 10) v -= 0.55; // pé mais escuro (umidade)
    for (const f of frisos) {
      if (y === f - 1) v = 4.6;
      else if (y === f) v = 3.2 + luzF;
      else if (y === f + 1) v = 0.6;
    }
    return tonDe(C.muro, v);
  };
  if (redonda) {
    for (let x = -rx - 2; x <= rx + 2; x++) {
      const r = Math.abs(x) <= rx ? rx : rx + 2;
      const nx = Math.max(-1, Math.min(1, x / r));
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx));
      const u = Math.asin(nx) / Math.PI + 0.5;
      const luzF = Math.max(0, -nx * 0.55 + nz * 0.62);
      const baixo = yb - 6 + Math.round(nz * 6);
      const cima = Math.abs(x) <= rx ? yt - 6 + Math.round(nz * 6) : yb - 14;
      for (let y = cima; y <= baixo; y++) b.px(cx + x, y, pedraTorre(y, u, luzF));
    }
  } else {
    // caixa: face da frente, o lado direito (profundidade) e cunhais claros
    for (let x = -rx; x <= rx; x++) {
      const u = (x + rx) / (2 * rx);
      const luzF = 0.66 - u * 0.18;
      for (let y = yt; y <= yb; y++) {
        let cor = pedraTorre(y, u, luzF);
        if (Math.abs(x) >= rx - 3 && Math.floor((yb - y) / 6) % 2 === (x < 0 ? 0 : 1)) cor = tonDe(C.muro, x < 0 ? 5 : 3.4);
        b.px(cx + x, y, cor);
      }
    }
    for (let d = 1; d <= 10; d++) for (let y = yt - Math.round(d * 0.7); y <= yb - Math.round(d * 0.7); y++) b.px(cx + rx + d, y, pedraTorre(y, 0.95, 0.06));
  }

  // hera subindo do pé, à esquerda
  if (!obras) {
    for (let y = yb - 52; y <= yb - 2; y++) {
      for (let x = -rx; x < -rx + 22; x++) {
        const lim = (yb - y) / 52;
        if (ruido(x + s, y, 4, s + 9) > 0.42 + lim * 0.5 && b.opaco(cx + x, y)) b.px(cx + x, y, tonDe(C.folha[3]!, 1 + ruido(x, y, 2, s) * 2.6));
      }
    }
  }

  if (obras) {
    obraDaTorre(p, b, s, cx, rx, yt, yb, band, redonda, o.cobertura ?? 'cone', telha);
  } else {
    // cornija com mísulas (e ameias falsas por baixo do beiral)
    const yc = yt - (redonda ? 3 : 0);
    const larg = rx + 6;
    for (let x = -larg; x <= larg + (redonda ? 0 : 9); x++) {
      for (let y = yc - 9; y <= yc; y++) {
        const f = (x + larg) / (2 * larg);
        let v = 3.8 - f * 2.4;
        if (y === yc - 9) v += 1;
        if (y >= yc - 3 && (x + 60) % 6 >= 4) v = 0.25; // vãos entre as mísulas
        b.px(cx + x, y - (redonda ? 0 : Math.max(0, Math.round((x - rx) * 0.7))), tonDe(C.muro, v));
      }
    }
    // telhado
    const eave = yc - 9;
    const altT = o.cobertura === 'cupula' ? 34 : o.cobertura === 'piramide' ? 54 : 64;
    if (o.cobertura === 'cupula') cupula(b, cx, eave, larg, telha, s);
    else if (o.cobertura === 'piramide') piramide(b, cx, eave, larg + 1, altT, telha, !redonda);
    else cone(b, cx, eave, larg + 2, altT, telha);
    // o mastro nasce no alto do telhado (na cúpula, em cima do lanternim)
    const topo = eave - altT;
    // FB-0018: torre da fileira de baixo (a Biblioteca) não leva a bandeira para cima do tapete da
    // fileira de cima: o mastro encurta até a bandeira ficar abaixo do nome
    const topoNaCena = (o.y + 3) * T - 1 - yb;
    const tapetesAcima = TORRES.filter((t) => t.acesso && t.acesso.y < o.y).map((t) => t.acesso!.y);
    const limite = tapetesAcima.length ? (Math.max(...tapetesAcima) + 1) * T + 4 - topoNaCena : -Infinity;
    const mastro = Math.max(8, Math.min(22, topo - limite));
    // mastro, pináculo dourado e bandeira ondulando
    b.ret(cx, topo - mastro, 1, mastro + 1, C.ferro[2]!);
    b.ret(cx - 1, topo - 2, 3, 2, rgb('#c99a3a'));
    b.px(cx, topo - mastro - 1, rgb('#f2d77a'));
    for (let x = 0; x < 20; x++) {
      const onda = Math.round(Math.sin(x * 0.5 + s) * 1.6);
      for (let y = 0; y < 10; y++) {
        if (x > 15 && Math.abs(y - 4.5) < (x - 15) * 1.3) continue;
        b.px(cx + 1 + x, topo - mastro + y + onda, y < 2 ? luz(band, 0.22) : y > 7 ? luz(band, -0.28) : (x + y) % 7 === 0 ? luz(band, -0.12) : band);
      }
    }
    // janelas em andares (acesas à noite)
    const jan = (jx: number, jy: number, grande = false) => janelaTorre(b, jx, jy, noite, grande);
    // 2º andar: duas janelas grandes; 3º andar: duas pequenas (no meio, o detalhe do app)
    jan(cx - 15, yb - 66, true);
    jan(cx + 7, yb - 66, true);
    jan(cx - 17, yb - 92);
    jan(cx + 11, yb - 92);
    // seteira no térreo
    b.ret(cx - 22, yb - 34, 2, 9, C.tinta);
    if (o.id === 'vernakula') {
      sino(b, cx, yt + 2);
      floreira(b, cx - 17, yb - 49);
      floreira(b, cx + 5, yb - 49);
      faixaPendurada(b, cx + 16, yb - 38, band);
    }
    if (o.id === 'maker') {
      luneta(b, cx + rx - 2, frisos[1]! + 2);
      rosaDosVentos(b, cx, yb - 88);
      faixaPendurada(b, cx - 27, yb - 38, band);
    }
    if (o.id === 'writer') {
      penaMedalhao(b, cx, yb - 88);
      floreira(b, cx - 17, yb - 49);
      floreira(b, cx + 5, yb - 49);
      faixaPendurada(b, cx - 27, yb - 38, band);
    }
    if (o.id === 'biblioteca') {
      livroAberto(b, cx, yb - 88);
      floreira(b, cx - 17, yb - 49);
      floreira(b, cx + 5, yb - 49);
      faixaPendurada(b, cx + 16, yb - 38, band);
    }
    porta(b, cx, yb, noite);
  }
  por(p, b, o.x * T + 24 - cx, (o.y + 3) * T - 1 - yb, (o.y + 3) * T - 1);
  p.chao.sombra(o.x * T + 24 + 18, (o.y + 3) * T - 4, 40, 12, 0.32);
  if (!obras) p.chao.brilho(o.x * T + 24, (o.y + 3) * T + 6, 34, C.luzQuente, 0.35);
}

/** Medalhão de pedra com a folha marfim e a pena azul-noite (o Writer). */
function penaMedalhao(b: Buf, cx: number, cy: number): void {
  b.elipse(cx + 0.5, cy + 0.5, 9, 8, C.muro[4]!);
  b.elipse(cx + 0.5, cy + 0.5, 7.5, 6.5, C.muro[2]!);
  const papel = rgb('#f4ead2');
  const sombra = rgb('#c9b98f');
  // a folha, com o canto dobrado e as linhas escritas
  b.ret(cx - 5, cy - 5, 8, 10, papel);
  b.ret(cx + 2, cy - 5, 1, 2, sombra);
  b.px(cx + 1, cy - 4, sombra);
  for (let k = 0; k < 4; k++) b.ret(cx - 4, cy - 3 + k * 2, k === 3 ? 3 : 5, 1, sombra);
  // a pena em diagonal, do canto de baixo à esquerda até em cima à direita
  const noite = rgb('#27305a');
  for (let k = 0; k < 9; k++) {
    b.px(cx - 1 + k, cy + 4 - k, noite);
    b.px(cx + k, cy + 4 - k, k > 1 && k < 8 ? luz(noite, 0.35) : noite);
  }
  b.px(cx - 2, cy + 5, rgb('#a4703a'));
  b.px(cx - 3, cy + 6, rgb('#11162a'));
}

/** Medalhão de pedra com um livro aberto e o marcador vermelho (a Biblioteca). */
function livroAberto(b: Buf, cx: number, cy: number): void {
  b.elipse(cx + 0.5, cy + 0.5, 9, 8, C.muro[4]!);
  b.elipse(cx + 0.5, cy + 0.5, 7.5, 6.5, C.muro[2]!);
  const papel = rgb('#f4ead2');
  const sombra = rgb('#c9b98f');
  // as duas páginas, curvas para o meio
  for (let x = 0; x < 6; x++) {
    const sobe = x < 2 ? 0 : x < 4 ? 1 : 1;
    b.ret(cx - 6 + x, cy - 3 + sobe, 1, 7 - sobe, x === 5 ? sombra : papel);
    b.ret(cx + 1 + x, cy - 3 + (x > 3 ? 0 : 1), 1, 7 - (x > 3 ? 0 : 1), x === 0 ? sombra : papel);
  }
  // linhas do texto
  for (let k = 0; k < 3; k++) {
    b.ret(cx - 5, cy - 1 + k * 2, 3, 1, sombra);
    b.ret(cx + 3, cy - 1 + k * 2, 3, 1, sombra);
  }
  // capa por baixo e o marcador
  b.ret(cx - 7, cy + 4, 15, 1, rgb('#2f5d50'));
  b.ret(cx, cy + 3, 1, 4, rgb('#9b3442'));
}

function floreira(b: Buf, x: number, y: number): void {
  b.ret(x - 1, y, 12, 3, C.madeira[2]!);
  b.ret(x - 1, y + 3, 12, 1, C.madeira[0]!);
  for (let k = 0; k < 6; k++) {
    b.px(x + k * 2, y - 1, C.folha[0]![3]!);
    b.px(x + k * 2 + 1, y - 2, C.flores[[5, 1, 3][k % 3]!]!);
  }
}

function faixaPendurada(b: Buf, x: number, y: number, cor: RGB): void {
  b.ret(x - 1, y, 12, 1, C.madeira[1]!);
  for (let yy = 1; yy < 26; yy++) {
    for (let xx = 0; xx < 10; xx++) {
      if (yy > 21 && Math.abs(xx - 4.5) < yy - 21) continue;
      b.px(x + xx, y + yy, xx === 0 || xx === 9 ? luz(cor, -0.35) : xx < 4 ? luz(cor, 0.12) : cor);
    }
  }
  b.ret(x + 3, y + 8, 4, 4, rgb('#9b3442'));
  b.ret(x + 4, y + 9, 2, 2, rgb('#f6dd8a'));
}

function rosaDosVentos(b: Buf, cx: number, cy: number): void {
  // medalhão de pedra com a rosa dos ventos (o Maker faz mapas)
  b.elipse(cx + 0.5, cy + 0.5, 8, 8, C.muro[4]!);
  b.elipse(cx + 0.5, cy + 0.5, 6.5, 6.5, rgb('#e9dcb8'));
  const ouro = rgb('#c99a3a');
  for (let k = -6; k <= 6; k++) {
    b.px(cx, cy + k, Math.abs(k) < 2 ? ouro : rgb('#5a4630'));
    b.px(cx + k, cy, Math.abs(k) < 2 ? ouro : rgb('#5a4630'));
  }
  b.px(cx, cy - 6, rgb('#9b3442'));
  b.px(cx, cy - 5, rgb('#9b3442'));
  for (const [dx, dy] of [[-3, -3], [3, -3], [-3, 3], [3, 3]] as const) b.px(cx + dx, cy + dy, rgb('#8a6a4a'));
}

function cone(b: Buf, cx: number, base: number, meia: number, alt: number, telha: RGB[]): void {
  const meiaEm = (y: number) => meia * Math.pow(1 - y / alt, 1.12);
  // a fileira y desce um pouco no meio (o cone é redondo): onde está o pixel dela na coluna x
  const onde = (y: number, x: number) => {
    const m = meiaEm(y);
    const nx = x / Math.max(1, m);
    return base - y + Math.round(Math.sqrt(Math.max(0, 1 - nx * nx)) * 4 * (1 - y / alt));
  };
  for (let y = 0; y <= alt; y++) {
    const m = meiaEm(y);
    for (let x = Math.floor(-m); x <= Math.ceil(m); x++) {
      const nx = x / Math.max(1, m);
      const fila = Math.floor(y / 4);
      const esc = ((x + (fila & 1) * 2.5 + 40) % 5) / 5;
      const escama = Math.abs(esc - 0.5) * 2;
      let v = 2.6 - nx * 1.8 - (y % 4 === 0 ? 0.9 : 0) - escama * 0.35 * (y % 4 === 3 ? 1 : 0);
      if (y < 2) v -= 1.2;
      const aqui = onde(y, x);
      // FB-0013: preenche até a fileira de cima. Antes ficavam buracos entre as fileiras curvas, e o
      // contorno os pintava de preto (os "arcos pretos" nos telhados)
      const acima = y < alt && Math.abs(x) <= Math.ceil(meiaEm(y + 1)) ? onde(y + 1, x) + 1 : aqui;
      for (let yy = Math.min(acima, aqui); yy <= aqui; yy++) b.px(cx + x, yy, tonDe(telha, v));
    }
  }
}

function piramide(b: Buf, cx: number, base: number, meia: number, alt: number, telha: RGB[], comLado: boolean): void {
  for (let y = 0; y <= alt; y++) {
    const t = y / alt;
    const m = meia * (1 - t);
    for (let x = Math.floor(-m); x <= Math.ceil(m); x++) {
      let v = 2.9 - (y % 5 === 0 ? 0.8 : 0) + (x < -m + 2 ? 0.6 : 0);
      if ((x + 60 + (Math.floor(y / 5) & 1) * 3) % 6 === 0) v -= 0.5;
      b.px(cx + x, base - y, tonDe(telha, v));
    }
    if (comLado) {
      // a água do lado direito, mais escura
      const md = 7 * (1 - t);
      for (let x = 0; x < md; x++) b.px(cx + m + 1 + x, base - y - Math.round(x * 0.9), tonDe(telha, 1.1 - (y % 5 === 0 ? 0.6 : 0)));
    }
  }
}

function cupula(b: Buf, cx: number, base: number, meia: number, telha: RGB[], s: number): void {
  const alt = 26;
  for (let y = 0; y <= alt; y++) {
    const t = y / alt;
    const m = meia * Math.sqrt(Math.max(0, 1 - t * t));
    for (let x = Math.floor(-m); x <= Math.ceil(m); x++) {
      const nx = x / Math.max(1, meia);
      const ny = t;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      let v = 2 + (-nx * 0.6 - ny * 0.2 + nz * 0.7) * 2;
      const nerv = Math.abs(Math.asin(Math.max(-1, Math.min(1, x / Math.max(1, m)))) * 6) % 1;
      if (nerv < 0.12) v -= 0.8;
      if (h(x, y, s) > 0.92) v += 0.6; // pátina
      b.px(cx + x, base - y, tonDe(telha, v));
    }
  }
  // lanternim no alto
  b.ret(cx - 3, base - alt - 5, 7, 5, C.muro[4]!);
  b.ret(cx - 1, base - alt - 4, 2, 3, C.tinta);
  b.ret(cx - 4, base - alt - 7, 9, 2, telha[1]!);
}

/** Janela em arco com moldura de pedra, caixilho e peitoril; vidro com reflexo de dia, luz quente à noite. */
function janelaTorre(b: Buf, x: number, y: number, noite: boolean, grande = false): void {
  const w = grande ? 8 : 6;
  const hh = grande ? 14 : 11;
  const meio = (w - 1) / 2;
  for (let yy = -2; yy < hh + 1; yy++) {
    for (let xx = -2; xx < w + 2; xx++) {
      const r = Math.hypot(xx - meio, (yy - meio) * 1.25);
      const fora = yy < meio && r > meio + 2.2;
      if (fora) continue;
      const vidro = xx >= 0 && xx < w && yy < hh && (yy >= meio || r <= meio + 0.3);
      if (!vidro) {
        b.px(x + xx, y + yy, xx >= w ? C.muro[1]! : yy >= hh ? C.muro[2]! : C.muro[5]!);
        continue;
      }
      const caixilho = Math.abs(xx - meio) < 0.6 || yy === Math.floor(hh * 0.55);
      const cor = caixilho
        ? noite
          ? C.chama[2]!
          : C.ferro[0]!
        : noite
          ? yy > hh * 0.6
            ? C.chama[1]!
            : C.vidroNoite
          : mistura(rgb('#2a3446'), C.vidroDia, xx - yy * 0.5 < 0 ? 0.65 : 0.12);
      b.px(x + xx, y + yy, cor, 1, noite && !caixilho ? true : noite);
    }
  }
  b.ret(x - 3, y + hh, w + 6, 2, C.muro[5]!);
  b.ret(x - 3, y + hh + 2, w + 6, 1, C.muro[1]!);
  b.brilho(x + meio, y + hh / 2, 18, C.luzQuente, 0.5);
}

function porta(b: Buf, cx: number, yb: number, noite: boolean): void {
  const w = 18;
  const hh = 26;
  const x0 = cx - w / 2;
  const y0 = yb - hh;
  // degrau
  b.ret(x0 - 4, yb - 2, w + 8, 3, C.pedra[4]!);
  b.ret(x0 - 4, yb + 1, w + 8, 1, C.pedra[1]!);
  // aduelas do arco e a porta de tábuas com ferragens
  for (let yy = -5; yy < hh - 2; yy++) {
    for (let xx = -4; xx < w + 4; xx++) {
      const dx = xx - (w - 1) / 2;
      const dy = (yy - 8) * 1.05;
      const r = Math.hypot(dx, Math.min(0, dy));
      const dentro = yy >= 8 ? Math.abs(dx) <= w / 2 - 0.5 : r <= w / 2 - 0.5;
      const arco = yy >= 8 ? Math.abs(dx) <= w / 2 + 3.5 : r <= w / 2 + 3.5;
      if (!arco) continue;
      if (dentro) {
        const tabua = Math.floor((xx + 40) / 4.5);
        let v = 2.3 + h(tabua, 0, 240) * 0.8 - ((xx + 40) % 4.5 < 1 ? 1.1 : 0) - (dx > 0 ? 0.4 : 0);
        if (yy === 10 || yy === 18) v = 0.5; // ferragens
        if ((yy === 10 || yy === 18) && (xx === 2 || xx === w - 3)) v = 4.5;
        b.px(x0 + xx, y0 + yy, tonDe(C.madeira, v));
      } else {
        const ang = Math.floor(Math.atan2(dy, dx) * 4.5);
        b.px(x0 + xx, y0 + yy, tonDe(C.muro, 4.2 - (ang & 1) * 0.9 - (xx > w ? 1.6 : 0) - (yy >= 8 && Math.floor(yy / 4) & 1 ? 0.5 : 0)));
      }
    }
  }
  b.px(x0 + w - 5, y0 + 14, rgb('#f2d77a'));
  b.px(x0 + w - 5, y0 + 15, rgb('#a8822e'));
  // lanternas dos dois lados da porta
  for (const lx of [x0 - 6, x0 + w + 2]) {
    b.ret(lx, y0 + 4, 4, 6, noite ? C.chama[1]! : mistura(C.vidroDia, C.ferro[2]!, 0.4), 1, noite);
    b.ret(lx, y0 + 3, 4, 1, C.ferro[0]!);
    b.ret(lx + 1, y0 + 2, 2, 1, C.ferro[1]!);
    b.ret(lx, y0 + 10, 4, 1, C.ferro[0]!);
    b.brilho(lx + 2, y0 + 8, 22, C.luzQuente, 0.6);
  }
}

/** Campanário no alto da torre do Vernákula: vão em arco com um sino dourado. */
function sino(b: Buf, cx: number, y: number): void {
  for (let yy = 0; yy < 18; yy++) {
    for (let xx = -8; xx <= 8; xx++) {
      const r = Math.hypot(xx, (yy - 8) * 1.1);
      if (yy < 8 && r > 8) continue;
      b.px(cx + xx, y + yy, Math.abs(xx) > 6 || (yy < 8 && r > 6.5) ? C.muro[5]! : rgb('#1a1420'));
    }
  }
  const ouro = rampa('#c99a3a');
  for (let yy = 0; yy < 10; yy++) {
    const m = 1.5 + yy * 0.42 + (yy > 7 ? 1 : 0);
    for (let x = Math.floor(-m); x <= Math.ceil(m); x++) b.px(cx + x, y + 4 + yy, tonDe(ouro, 2.8 - x * 0.45 + (yy === 9 ? -0.8 : 0)));
  }
  b.ret(cx - 5, y + 3, 11, 1, C.madeira[1]!);
  b.px(cx, y + 15, rgb('#7a5a20'));
  b.ret(cx - 9, y + 18, 19, 2, C.muro[5]!);
}

function luneta(b: Buf, x: number, y: number): void {
  // sacada de madeira com uma luneta apontada para o céu
  b.ret(x - 6, y, 18, 2, C.madeira[3]!);
  b.ret(x - 6, y + 2, 18, 1, C.madeira[0]!);
  for (let k = 0; k < 5; k++) b.ret(x - 5 + k * 4, y - 7, 1, 7, C.madeira[2]!);
  b.ret(x - 6, y - 8, 18, 1, C.madeira[3]!);
  b.linha(x - 4, y + 3, x - 1, y + 7, C.madeira[1]!);
  b.linha(x + 10, y + 3, x + 7, y + 7, C.madeira[1]!);
  const lat = rampa('#b8913a');
  for (let k = 0; k < 18; k++) {
    b.px(x + 2 + k, y - 5 - Math.round(k * 0.62), lat[4]!);
    b.px(x + 2 + k, y - 4 - Math.round(k * 0.62), lat[2]!);
    b.px(x + 2 + k, y - 3 - Math.round(k * 0.62), lat[1]!);
  }
  b.ret(x + 19, y - 18, 2, 4, rgb('#cfe6f2'));
}

/**
 * Torre em obras: o corpo até a metade com o topo irregular, andaimes, guindaste, pedras, uma lona na
 * cor do app e, por cima, o esqueleto de madeira do telhado que ela vai ter (cone, pirâmide ou cúpula).
 */
function obraDaTorre(p: Pincel, b: Buf, s: number, cx: number, rx: number, yt: number, yb: number, band: RGB, redonda: boolean, cobertura: string, telha: RGB[]): void {
  // topo irregular: apaga blocos do alto, mostra a espessura da parede
  for (let x = -rx - 2; x <= rx + 11; x++) {
    const falta = Math.floor(h(Math.floor((x + 40) / 6), 0, s + 20) * 3) * 6;
    for (let y = yt - 12; y < yt + falta; y++) {
      if (b.dentro(cx + x, y)) b.d[(y * b.w + cx + x) * 4 + 3] = 0;
    }
    const topo = yt + falta;
    if (b.opaco(cx + x, topo)) {
      b.px(cx + x, topo, C.muro[5]!);
      b.px(cx + x, topo + 1, C.muro[4]!);
      b.px(cx + x, topo + 2, C.muro[2]!);
    }
  }
  // porta: o vão escuro, tábuas pregadas em X
  for (let yy = 0; yy < 24; yy++) for (let xx = 0; xx < 16; xx++) if (yy > 5 || Math.hypot(xx - 7.5, (yy - 6) * 1.2) < 8) b.px(cx - 8 + xx, yb - 24 + yy, mistura(C.tinta, C.madeira[0]!, 0.25));
  b.linha(cx - 8, yb - 16, cx + 7, yb - 4, C.madeiraClara[2]!);
  b.linha(cx - 8, yb - 4, cx + 7, yb - 16, C.madeiraClara[3]!);
  // esqueleto do telhado futuro: caibros na cor da madeira, uma lona na cor do telhado em parte dele
  const base = yt - 26;
  const larg = rx + 6;
  if (cobertura === 'cupula') {
    for (let k = -3; k <= 3; k++) {
      for (let a = 0; a <= 40; a++) {
        const t = a / 40;
        const x = Math.sin((k / 3.4) * (Math.PI / 2)) * larg * Math.cos(t * (Math.PI / 2));
        b.px(cx + x, base - Math.sin(t * (Math.PI / 2)) * 28, C.madeira[k < 0 ? 3 : 1]!);
      }
    }
    for (let x = -larg; x <= larg; x++) b.px(cx + x, base, C.madeira[2]!);
  } else {
    const alt = cobertura === 'piramide' ? 50 : 64;
    for (let k = 0; k <= 6; k++) {
      const bx = cx - larg + (k * 2 * larg) / 6;
      b.linha(bx, base, cx, base - alt, C.madeira[k < 3 ? 3 : 1]!);
    }
    for (const t of [0, 0.35, 0.65]) {
      const m = larg * (1 - t);
      b.ret(Math.round(cx - m), Math.round(base - alt * t), Math.round(m * 2), 2, C.madeira[2]!);
    }
    // lona do telhado cobrindo o lado esquerdo de baixo
    for (let y = 0; y < alt * 0.35; y++) {
      const m = larg * (1 - y / alt);
      for (let x = Math.floor(-m); x < -m * 0.15; x++) b.px(cx + x, base - y, tonDe(telha, 2.4 + ((x + y) % 5 === 0 ? -0.6 : 0)));
    }
  }
  // andaimes: varas, pranchas, travas em X (até perto do telhado)
  const varas = [cx - rx - 5, cx - 1, cx + rx + (redonda ? 4 : 12)];
  const altoA = base + 4;
  for (const vx of varas) {
    b.ret(vx, altoA, 2, yb - altoA, C.madeira[2]!);
    b.ret(vx + 1, altoA, 1, yb - altoA, C.madeira[1]!);
  }
  for (let py = yb - 24; py >= altoA; py -= 24) {
    b.ret(varas[0]! - 3, py, varas[2]! - varas[0]! + 8, 3, C.madeiraClara[3]!);
    b.ret(varas[0]! - 3, py + 3, varas[2]! - varas[0]! + 8, 1, C.madeira[0]!);
    for (let k = 0; k < varas[2]! - varas[0]! + 8; k += 8) b.px(varas[0]! - 3 + k, py, C.madeira[1]!);
    if (py - 24 >= altoA) {
      for (let k = 0; k < 2; k++) {
        b.linha(varas[k]! + 2, py, varas[k + 1]!, py - 24, C.madeira[2]!);
        b.linha(varas[k]! + 2, py - 24, varas[k + 1]!, py, C.madeira[1]!);
      }
    }
  }
  // escada encostada
  for (let k = 0; k < 30; k++) {
    b.px(varas[0]! - 8 + Math.round(k * 0.15), yb - k, C.madeira[2]!);
    b.px(varas[0]! - 4 + Math.round(k * 0.15), yb - k, C.madeira[1]!);
    if (k % 4 === 2) b.ret(varas[0]! - 8 + Math.round(k * 0.15), yb - k, 5, 1, C.madeira[3]!);
  }
  // guindaste: mastro, braço, corda e uma pedra pendurada
  const gx = varas[2]! + 5;
  const gTopo = base - 30;
  b.ret(gx, gTopo, 2, yb - gTopo, C.madeira[1]!);
  b.ret(gx - 26, gTopo, 30, 2, C.madeira[2]!);
  b.linha(gx - 22, gTopo + 2, gx, gTopo + 14, C.madeira[0]!);
  b.ret(gx - 20, gTopo + 2, 1, 26, rgb('#d8c9a0'));
  b.ret(gx - 24, gTopo + 28, 9, 6, C.muro[3]!);
  b.ret(gx - 24, gTopo + 28, 9, 1, C.muro[5]!);
  b.ret(gx - 24, gTopo + 33, 9, 1, C.muro[1]!);
  // lona na cor do app pendurada no andaime
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 18; x++) {
      const dobra = Math.sin(x * 0.8 + s) * 0.5;
      b.px(cx - rx + 4 + x, yb - 50 + y + (y > 21 ? Math.round(dobra) : 0), luz(band, x % 5 === 0 ? -0.25 : dobra * 0.3 - y * 0.01));
    }
  }
  b.ret(cx - rx + 4, yb - 51, 18, 1, C.madeira[1]!);
  // pilha de pedras e de tábuas no pé, um balde de argamassa
  for (const [px, py] of [[cx - rx - 14, yb - 5], [cx - rx - 7, yb - 5], [cx - rx - 11, yb - 10]] as const) {
    b.ret(px, py, 7, 5, C.muro[3]!);
    b.ret(px, py, 7, 1, C.muro[5]!);
    b.ret(px + 6, py, 1, 5, C.muro[1]!);
  }
  for (let k = 0; k < 3; k++) {
    b.ret(cx + rx - 2, yb - 3 - k * 2, 20, 2, C.madeiraClara[2 + (k & 1)]!);
    b.px(cx + rx - 2, yb - 3 - k * 2, C.madeira[0]!);
  }
  b.ret(cx + 12, yb - 6, 6, 6, C.madeira[1]!);
  b.ret(cx + 12, yb - 6, 6, 1, rgb('#d8d0c0'));
  void p;
}


// ---------- enfeites do pátio ----------

export function poste(p: Pincel, o: Objeto): void {
  const b = novo(p, 14, 44);
  const cx = 7;
  const yb = 42;
  b.ret(cx - 3, yb - 3, 7, 3, C.ferro[1]!);
  b.ret(cx - 2, yb - 4, 5, 1, C.ferro[2]!);
  b.ret(cx - 1, 10, 2, yb - 13, C.ferro[2]!);
  b.ret(cx, 10, 1, yb - 13, C.ferro[0]!);
  // lanterna
  b.ret(cx - 3, 1, 7, 2, C.ferro[1]!);
  b.ret(cx - 4, 3, 9, 1, C.ferro[0]!);
  for (let y = 4; y < 11; y++) {
    for (let x = -3; x <= 3; x++) {
      const grade = Math.abs(x) === 3 || y === 10;
      b.px(cx + x, y, grade ? C.ferro[1]! : p.noite ? (Math.abs(x) < 2 && y > 5 ? C.chama[0]! : C.chama[1]!) : mistura(C.vidroDia, C.ferro[3]!, x > 0 ? 0.4 : 0), 1, !grade && p.noite);
    }
  }
  b.px(cx, 0, C.ferro[2]!);
  const X = o.x * T + 8 - cx;
  const Y = o.y * T + T - 2 - yb;
  por(p, b, X, Y, o.y * T + T - 1);
  p.chao.sombra(o.x * T + 11, o.y * T + T - 3, 5, 2, 0.25);
  p.chao.brilho(o.x * T + 8, o.y * T + T - 4, 46, C.luzQuente, 0.55);
  // FB-0014: à noite a lanterna também brilha no ar (um halo quente em volta do vidro), não só no chão
  if (p.noite) {
    const R = 14;
    const halo = new Buf(R * 2 + 1, R * 2 + 1, p.noite, p.luar);
    for (let y = -R; y <= R; y++) {
      for (let x = -R; x <= R; x++) {
        const r = Math.hypot(x, y * 1.1) / R;
        if (r >= 1) continue;
        halo.px(R + x, R + y, C.luzQuente, (1 - r) * (1 - r) * 0.5, true);
      }
    }
    // o halo fica por cima do poste (base um pouco abaixo do pé), sem contorno
    p.sprites.push({ x: X + cx - R, y: Y + 7 - R, base: o.y * T + T - 0.5, buf: halo });
  }
}

export function banco(p: Pincel, o: Objeto): void {
  const W = 34;
  const b = novo(p, W, 20);
  const yb = 18;
  // pés de ferro
  for (const x of [3, W - 6]) b.ret(x, yb - 9, 3, 9, C.ferro[1]!);
  // encosto (duas tábuas) e assento (três)
  // FB-0024: madeira ESCURA (o chão dos halls é de tábuas claras: o banco de madeira clara sumia nele)
  for (const [y, v] of [[yb - 17, 2.4], [yb - 14, 1.8]] as const) b.ret(1, y, W - 2, 2, tonDe(C.madeira, v));
  b.ret(3, yb - 12, 2, 4, C.ferro[0]!);
  b.ret(W - 5, yb - 12, 2, 4, C.ferro[0]!);
  for (const [y, v] of [[yb - 9, 2.6], [yb - 7, 1.9], [yb - 5, 1.3]] as const) b.ret(0, y, W, 2, tonDe(C.madeira, v));
  b.ret(0, yb - 3, W, 1, C.tinta);
  // FB-0004: o banco cabe no próprio ladrilho (o encosto não invade o de cima: quem passa atrás não "pisa" nele)
  por(p, b, o.x * T - 1, o.y * T + T + 2 - yb, o.y * T + T - 1);
  p.chao.sombra(o.x * T + 18, o.y * T + T - 2, 16, 3, 0.25);
}

export function poco(p: Pincel, o: Objeto): void {
  const W = 34;
  const H = 54;
  const b = novo(p, W, H);
  const cx = W / 2;
  const yb = H - 2;
  // anel de pedra (face da frente e boca escura)
  for (let y = yb - 18; y <= yb; y++) {
    for (let x = -13; x <= 13; x++) {
      const nx = x / 13;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx));
      const topo = yb - 18 + Math.round((1 - nz) * 0);
      if (y < topo) continue;
      const fila = Math.floor((yb - y) / 5);
      const ju = (yb - y) % 5 === 0 || Math.floor((x + 20 + (fila & 1) * 3) / 6) !== Math.floor((x + 21 + (fila & 1) * 3) / 6);
      b.px(cx + x, y + Math.round(nz * 3), tonDe(C.pedra, ju ? 1 : 2 + (-nx * 0.6 + nz * 0.5) * 2));
    }
  }
  b.elipse(cx, yb - 18, 13, 5, C.pedra[4]!);
  b.elipse(cx, yb - 18, 10, 3.4, rgb('#141c26'));
  // esteios, telhadinho, sarilho, corda e balde
  b.ret(cx - 13, yb - 46, 3, 30, C.madeira[2]!);
  b.ret(cx + 11, yb - 46, 3, 30, C.madeira[1]!);
  b.ret(cx - 12, yb - 38, 25, 2, C.madeira[3]!);
  const telhaP = rampa('#8a4a34');
  for (let y = 0; y < 10; y++) {
    const m = 17 - y * 1.1;
    for (let x = Math.floor(-m); x <= Math.ceil(m); x++) b.px(cx + x, yb - 46 - y + 6, tonDe(telhaP, 2.6 - x * 0.08 - (y % 3 === 0 ? 0.8 : 0)));
  }
  b.ret(cx, yb - 36, 1, 14, rgb('#d8c9a0'));
  b.ret(cx - 3, yb - 23, 7, 5, C.madeira[2]!);
  b.ret(cx - 3, yb - 23, 7, 1, C.ferro[1]!);
  por(p, b, o.x * T + 16 - cx, (o.y + 2) * T - 1 - yb, (o.y + 2) * T - 1);
  p.chao.sombra(o.x * T + 22, (o.y + 2) * T - 4, 15, 5, 0.28);
}

export function barril(p: Pincel, o: Objeto, comMapas = false): void {
  const b = novo(p, 16, 24);
  const yb = 22;
  for (let y = yb - 15; y <= yb; y++) {
    const t = (y - (yb - 15)) / 15;
    const m = 5.2 + Math.sin(t * Math.PI) * 1.4;
    for (let x = Math.floor(-m); x <= Math.ceil(m); x++) {
      const nx = x / m;
      let v = 2.4 - nx * 1.4 + (Math.abs(x) % 3 === 0 ? -0.3 : 0);
      if (y === yb - 12 || y === yb - 3) v = 0.4;
      b.px(8 + x, y, v < 0.5 ? C.ferro[1]! : tonDe(C.madeira, v));
    }
  }
  b.elipse(8, yb - 15, 5.2, 2, C.madeira[3]!);
  if (comMapas) {
    for (let k = 0; k < 4; k++) {
      const x = 4 + k * 2;
      b.ret(x, yb - 22 + (k & 1) * 2, 2, 8, rgb('#efe2c0'));
      b.px(x, yb - 22 + (k & 1) * 2, rgb('#c9a24a'));
      b.px(x + 1, yb - 22 + (k & 1) * 2 + 7, rgb('#b8a07a'));
    }
  }
  por(p, b, o.x * T, o.y * T + T - 1 - yb, o.y * T + T - 1);
  p.chao.sombra(o.x * T + 10, o.y * T + T - 2, 6, 2.2, 0.28);
}

export function caixote(p: Pincel, o: Objeto): void {
  const b = novo(p, 16, 18);
  const yb = 16;
  b.ret(1, yb - 13, 14, 14, C.madeiraClara[2]!);
  b.ret(1, yb - 13, 14, 4, C.madeiraClara[3]!);
  b.ret(1, yb - 9, 14, 1, C.madeira[0]!);
  for (const y of [yb - 6, yb - 2]) b.ret(1, y, 14, 1, C.madeira[1]!);
  b.linha(2, yb - 8, 14, yb, C.madeira[1]!);
  b.ret(14, yb - 13, 1, 14, C.madeira[1]!);
  por(p, b, o.x * T, o.y * T + T - 1 - yb, o.y * T + T - 1);
  p.chao.sombra(o.x * T + 10, o.y * T + T - 2, 7, 2.2, 0.28);
}

export function feno(p: Pincel, o: Objeto): void {
  const b = novo(p, 18, 16);
  const yb = 14;
  for (let y = 2; y <= yb; y++) {
    for (let x = 1; x < 17; x++) {
      const d = Math.hypot((x - 8.5) / 8, (y - 8.5) / 6.5);
      if (d > 1) continue;
      const v = 2.6 - (x - 8.5) * 0.12 - (y - 8.5) * 0.1 + (h(x, y >> 1, 270) - 0.5) * 1.4;
      b.px(x, y, tonDe(C.trigo, v));
    }
  }
  b.ret(6, 3, 1, 11, C.trigo[0]!);
  b.ret(12, 3, 1, 11, C.trigo[0]!);
  por(p, b, o.x * T - 1, o.y * T + T - 1 - yb, o.y * T + T - 1);
  p.chao.sombra(o.x * T + 10, o.y * T + T - 2, 8, 2.5, 0.28);
}

export function placa(p: Pincel, o: Objeto): void {
  const b = novo(p, 22, 28);
  const yb = 26;
  b.ret(10, 4, 3, yb - 3, C.madeira[2]!);
  b.ret(12, 4, 1, yb - 3, C.madeira[1]!);
  // duas tábuas em seta (sem letras: o nome dos lugares fica nos tapetes e na lista)
  for (const [y, dir] of [[5, 1], [12, -1]] as const) {
    for (let yy = 0; yy < 5; yy++) {
      for (let xx = 0; xx < 15; xx++) {
        const ponta = dir === 1 ? xx > 11 && Math.abs(yy - 2) > 14 - xx : xx < 3 && Math.abs(yy - 2) > xx;
        if (ponta) continue;
        b.px((dir === 1 ? 5 : 1) + xx, y + yy, tonDe(C.madeiraClara, yy === 0 ? 3.8 : yy === 4 ? 1.6 : 2.8));
      }
    }
  }
  por(p, b, o.x * T - 3, o.y * T + T - 1 - yb, o.y * T + T - 1);
  p.chao.sombra(o.x * T + 12, o.y * T + T - 2, 4, 1.6, 0.25);
}
