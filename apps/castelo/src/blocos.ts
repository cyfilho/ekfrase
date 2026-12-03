// SPDX-License-Identifier: MPL-2.0

/**
 * Os BLOCOS provisórios do castelo central (A1, `central.ts`): cada coisa nova no lugar e no tamanho certos, para
 * conferir a planta antes da arte (A2). `alto` > 0 = uma caixa (o tampo visto de cima e a frente com `alto`
 * ladrilhos); `alto` 0 = chapado (uma porta ou um retrato na parede, o mapa, a ponte). Em obras: listras na frente
 * (caixa), tábuas em X (porta) ou um pano por cima (retrato). O castelo ganha as cinco torres da logo.
 */
import { C, tonDe } from './cores';
import { T } from './chao';
import type { Objeto } from './mundo';
import type { Pincel } from './objetos';
import { Buf, h, luz, mistura, rampa, rgb, type RGB } from './pixels';

const AMBAR = rgb('#d9a441');

export function bloco(p: Pincel, o: Objeto): void {
  const b = o.bloco;
  if (!b) return;
  if (o.papel === 'castelo') return castelo(p, o, b.cor);
  if (o.papel === 'construcao' && b.alto > 0) return obraCoberta(p, o, b.cor, b.alto);
  if (b.alto > 0) return caixa(p, o, b.cor, b.alto);
  if (o.app === 'aldeia') return ponteImprovisada(p, o);
  chapado(p, o, b.cor);
}

/**
 * A ponte da Aldeia, improvisada (pedido do Alcy, 20/11): dois troncos atravessando o rio, as tábuas desencontradas
 * (larguras, comprimentos e cores diferentes, umas tortas), amarradas com corda nas pontas; o corrimão de corda frouxa
 * em estacas tortas do lado de cima; e um vão onde falta tábua (ainda não dá para passar: a Aldeia está em obras), com
 * uma tábua solta enganchada. A sombra da ponte escurece a água embaixo.
 */
function ponteImprovisada(p: Pincel, o: Objeto): void {
  const W = o.w * T;
  const H = o.h * T + 14;
  const buf = new Buf(W, H, p.noite, p.luar);
  const top = 14;
  const corda = rgb('#8a6a40');
  const obras = o.estado === 'obras';
  // a sombra na água, embaixo
  for (let x = 0; x < W; x++) for (let y = top + 34; y < top + 38; y++) buf.px(x, y, C.agua[0]!, 0.45);
  // os dois troncos (redondos: claro em cima, escuro embaixo, nós e casca)
  const tronco = (y0: number) => {
    for (let x = -2; x < W + 2; x++) {
      for (let k = 0; k < 4; k++) buf.px(x, y0 + k, tonDe(C.madeira, [3, 2, 1, 0][k]! + (h(x >> 2, y0, 4) > 0.8 ? -0.6 : 0)));
      if (h(x, y0, 6) > 0.93) buf.px(x, y0 + 1, tonDe(C.madeira, 0));
    }
  };
  tronco(top + 6);
  tronco(top + 28);
  // as tábuas desencontradas
  const vao: [number, number] = obras ? [Math.round(W * 0.45), Math.round(W * 0.45) + 9] : [-1, -1];
  let x = 0;
  let n = 0;
  while (x < W) {
    const larg = 5 + Math.floor(h(n, 1, 21) * 3);
    if (!(x + larg > vao[0] && x < vao[1])) {
      const dy = Math.round((h(n, 2, 21) - 0.5) * 4);
      const comp = 26 + Math.floor(h(n, 3, 21) * 6);
      const y0 = top + 4 + dy + Math.floor((32 - comp) / 2);
      const base = 1.6 + h(n, 4, 21) * 1.6;
      for (let yy = 0; yy < comp; yy++) {
        const torto = Math.round(((yy - comp / 2) / comp) * (h(n, 5, 21) - 0.5) * 3);
        for (let xx = 0; xx < larg - 1; xx++) {
          const veio = (xx + Math.floor(yy / 7) + n) % 4 === 0 ? -0.6 : 0;
          buf.px(x + xx + torto, y0 + yy, tonDe(C.madeira, base + (xx === 0 ? 0.8 : xx === larg - 2 ? -0.7 : 0) + veio));
        }
        buf.px(x + larg - 1 + torto, y0 + yy, tonDe(C.madeira, 0));
      }
      // os pregos
      buf.px(x + 1, top + 8 + dy, C.ferro[3]!);
      buf.px(x + 1, top + 30 + dy, C.ferro[3]!);
    }
    x += larg;
    n++;
  }
  // a tábua solta, enganchada atravessada no vão
  if (obras) {
    buf.linha(vao[0] - 2, top + 26, vao[1] + 1, top + 12, tonDe(C.madeira, 3));
    buf.linha(vao[0] - 1, top + 27, vao[1] + 2, top + 13, tonDe(C.madeira, 2));
    buf.linha(vao[0], top + 28, vao[1] + 3, top + 14, tonDe(C.madeira, 0));
  }
  // as amarras de corda nas pontas dos troncos
  for (const ax of [2, W - 5]) {
    for (const ty of [top + 5, top + 27]) {
      for (let k = 0; k < 6; k++) buf.px(ax + (k % 3), ty + k, (k % 2 === 0 ? corda : luz(corda, -0.35)));
    }
  }
  // o corrimão de corda frouxa em estacas tortas (do lado de cima)
  const estacas = [3, Math.round(W * 0.3), Math.round(W * 0.72), W - 4];
  const ponta = estacas.map((ex, i) => ({ x: ex + (i % 2 === 0 ? 1 : -1), y: 0 + (i === 1 ? 2 : 0) }));
  estacas.forEach((ex, i) => {
    buf.linha(ex, top + 9, ponta[i]!.x, ponta[i]!.y + 2, tonDe(C.madeira, 2));
    buf.linha(ex + 1, top + 9, ponta[i]!.x + 1, ponta[i]!.y + 2, tonDe(C.madeira, 0));
  });
  for (let i = 0; i < ponta.length - 1; i++) {
    const a = ponta[i]!;
    const b = ponta[i + 1]!;
    for (let xx = a.x; xx <= b.x; xx++) {
      const u = (xx - a.x) / Math.max(1, b.x - a.x);
      const y = Math.round(a.y + 3 + (b.y - a.y) * u + Math.sin(Math.PI * u) * 4);
      buf.px(xx, y, (xx % 3 === 0 ? luz(corda, -0.4) : corda));
    }
  }
  guardar(p, buf, o.x * T, o.y * T - 14, (o.y + o.h) * T - 1);
}

function guardar(p: Pincel, buf: Buf, x: number, y: number, base: number): void {
  buf.contorno(C.tinta);
  p.sprites.push({ x, y, base, buf });
}

/** A caixa: o tampo (luz de cima à esquerda) e a frente com as juntas de cada ladrilho. */
function caixa(p: Pincel, o: Objeto, cor: string, alto: number): void {
  const W = o.w * T;
  const topo = o.h * T;
  const frente = alto * T;
  const buf = new Buf(W, topo + frente, p.noite, p.luar);
  const r = rampa(cor);
  for (let y = 0; y < topo; y++) {
    for (let x = 0; x < W; x++) {
      const borda = x < 2 || y < 2 ? 4 : x >= W - 2 || y >= topo - 2 ? 2 : 3;
      const junta = (x % T === 0 || y % T === 0) && borda === 3;
      buf.px(x, y, tonDe(r, junta ? 2.4 : borda - (h(x >> 2, y >> 2, 31) > 0.85 ? 0.4 : 0)));
    }
  }
  for (let y = topo; y < topo + frente; y++) {
    for (let x = 0; x < W; x++) {
      const yy = y - topo;
      let cor2: RGB = tonDe(r, 1.6 - (x / W) * 0.6 + (yy < 2 ? 0.6 : 0));
      if (x % T === 0 || (yy > 0 && yy % 8 === 0)) cor2 = tonDe(r, 0.6);
      if (o.estado === 'obras' && ((x + yy) >> 2) % 2 === 0) cor2 = yy % 8 === 0 ? C.tinta : AMBAR;
      buf.px(x, y, cor2);
    }
  }
  // as janelas da frente (acendem à noite)
  for (let k = 1; k < o.w; k += 2) {
    const wx = k * T + 6;
    if (frente >= 24) buf.ret(wx, topo + 6, 4, 7, p.noite ? C.vidroNoite : C.vidroDia, 1, p.noite);
  }
  const y0 = (o.y + o.h) * T - topo - frente;
  guardar(p, buf, o.x * T, y0, (o.y + o.h) * T - 1);
  p.chao.sombra(o.x * T + W / 2 + 6, (o.y + o.h) * T - 2, W / 2 + 4, 5, 0.3);
}

/**
 * A construção ainda por desenhar, coberta por uma LONA (pedido do Alcy, 20/11: a estufa e o anfiteatro foram ao ar
 * antes da arte deles; hoje os dois têm a deles, `estufa.ts` desde a A2-9 e `anfiteatro.ts` desde a A2-10, e a lona
 * fica para a próxima construção dos terrenos). Os postes do andaime furam a lona em cima e ela cai em festões entre eles; por cima, as dobras
 * de tensão que saem da ponta de cada poste; na frente, as dobras de cortina, a corda que a cinge, um remendo costurado
 * e a barra ondulada presa por pedras; as cordas dos cantos descem às estacas. No chão, a escada encostada e a pilha de
 * tábuas; no poste mais alto, a flâmula na cor do app que vai morar ali. A luz vem de cima, à esquerda.
 */
function obraCoberta(p: Pincel, o: Objeto, cor: string, alto: number): void {
  const W = o.w * T;
  const topo = o.h * T;
  const frente = alto * T;
  const extra = 24;
  const H = extra + topo + frente;
  const buf = new Buf(W, H, p.noite, p.luar);
  const s = o.x * 7 + o.y * 3;
  // cada obra com a sua lona: a estufa num pano cru esverdeado, o anfiteatro num de terracota desbotada
  const lona = rgb(alto >= 3 ? '#b9b58e' : '#c49a74');
  const tom = (t: number): RGB => luz(lona, Math.max(-0.7, Math.min(0.55, t)));
  const m = 8;
  // os postes: x, a ponta (onde a lona pendura) e quanto passa da lona
  const fr = [0.06, 0.36, 0.64, 0.94];
  const postes = fr.map((f, i) => ({ x: Math.round(m + f * (W - 2 * m)), y: extra + (i === 1 || i === 2 ? 2 : 12) + (i === 2 ? 3 : 0) }));
  const eave0 = extra + topo;
  /** O festão entre dois postes (0 no poste, 1 no meio do vão). */
  const vao = (x: number): { i: number; u: number } => {
    for (let i = 0; i < postes.length - 1; i++) {
      const a = postes[i]!.x;
      const b = postes[i + 1]!.x;
      if (x >= a && x <= b) return { i, u: (x - a) / (b - a) };
    }
    return { i: -1, u: 0 };
  };
  const cimo = (x: number): number => {
    const a = postes[0]!;
    const z = postes[postes.length - 1]!;
    if (x < a.x) return a.y + ((a.x - x) / (a.x - m + 1)) * (topo * 0.55);
    if (x > z.x) return z.y + ((x - z.x) / (W - m - z.x + 1)) * (topo * 0.55);
    const { i, u } = vao(x);
    const pa = postes[i]!;
    const pb = postes[i + 1]!;
    return pa.y + (pb.y - pa.y) * u + Math.sin(Math.PI * u) * 11;
  };
  const beiral = (x: number): number => {
    const { i, u } = vao(x);
    return eave0 + (i < 0 ? 2 : Math.sin(Math.PI * u) * 5);
  };
  const barra = (x: number): number => H - 3 - Math.round(Math.abs(Math.sin(x * 0.33 + s)) * 2);
  const lados = (y: number): [number, number] => {
    const e = beiral(W / 2);
    const f = y <= e ? 0 : Math.min(1, (y - e) / (H - e));
    const xl = Math.round(m - (m - 3) * f);
    return [xl, W - 1 - xl];
  };

  // a lona
  for (let y = 0; y < H; y++) {
    const [xl, xr] = lados(y);
    for (let x = xl; x <= xr; x++) {
      const yc = cimo(x);
      if (y < yc || y > barra(x)) continue;
      const ye = beiral(x);
      const grao = (h(x, y, s) - 0.5) * 0.07 - ((x + y) % 4 === 0 ? 0.03 : 0);
      let t: number;
      if (y < ye) {
        // o teto, visto de cima: claro em cima, escurecendo para o beiral; mais escuro no meio dos festões
        // a cumeeira: a lona dobra sobre a quina de trás (a água de trás, clara, e a da frente, que escurece)
        const { u } = vao(x);
        const cume = extra + topo * 0.36 + Math.sin(Math.PI * u) * 4;
        if (y < cume) t = 0.28 + ((y - yc) / Math.max(1, cume - yc)) * 0.14;
        else {
          const v = (y - cume) / Math.max(1, ye - cume);
          // as dobras que descem da cumeeira e se abrem até o beiral
          const desce = Math.sin(((x - W / 2) / (1 + v * 0.6)) / 6.5 + s) * (0.05 + 0.13 * v);
          t = 0.14 - v * 0.24 + desce;
        }
        if (Math.abs(y - cume) < 1) t = 0.5;
        else if (y - cume >= 1 && y - cume < 3) t -= 0.12;
        t -= Math.sin(Math.PI * u) * 0.1 + (x / W) * 0.14;
        // as dobras de tensão, saindo da ponta de cada poste
        for (const q of postes) {
          const dy = y - q.y;
          if (dy <= 0 || dy > 46) continue;
          for (const k of [-2.1, -0.8, 0.8, 2.1]) {
            const d = x - q.x - k * dy;
            if (Math.abs(d) < 0.8) t -= 0.32 * (1 - dy / 46);
            else if (d > 0.8 && d < 2) t += 0.12 * (1 - dy / 46);
          }
        }
        if (ye - y < 2) t += 0.2; // a quina do beiral pega luz
      } else {
        // a frente: as dobras de cortina, a luz da esquerda e o escuro embaixo
        const xs = x + Math.sin(y / 9 + s) * 3 + Math.sin(x / 23 + s) * 6;
        const dobra = Math.sin((xs / 13) * Math.PI * 2) * 0.7 + Math.sin((xs / 31) * Math.PI * 2 + 1) * 0.5;
        t = 0.02 + dobra * 0.15 - (x / W) * 0.22 - Math.max(0, (y - (H - 16)) / 16) * 0.25;
        if (y - ye < 3) t -= 0.32 - (y - ye) * 0.08; // a sombra do beiral
      }
      buf.px(x, y, tom(t + grao));
    }
  }

  // o remendo costurado na frente (e um menor no teto)
  const remendo = (rx: number, ry: number, rw: number, rh: number) => {
    const c = mistura(lona, rgb('#9c8466'), 0.55);
    for (let y = ry; y < ry + rh; y++) {
      for (let x = rx; x < rx + rw; x++) {
        if (!buf.opaco(x, y)) continue;
        const borda = x === rx || y === ry || x === rx + rw - 1 || y === ry + rh - 1;
        buf.px(x, y, borda && (x + y) % 2 === 0 ? luz(c, -0.45) : luz(c, (x === rx || y === ry ? 0.12 : 0) - (x / W) * 0.15 + (h(x, y, s + 5) - 0.5) * 0.06));
      }
    }
  };
  remendo(Math.round(W * 0.6), eave0 + Math.round(frente * 0.3), 17, Math.min(13, frente - 12));
  remendo(Math.round(W * 0.2), extra + Math.round(topo * 0.45), 12, 9);

  // a corda que cinge a frente, caindo entre os postes, com os nós
  const corda = rgb('#8a6a40');
  const cy0 = eave0 + Math.round(frente * 0.55);
  for (let x = 3; x < W - 3; x++) {
    const { i, u } = vao(x);
    const y = cy0 + Math.round((i < 0 ? 1 : Math.sin(Math.PI * u)) * 3);
    if (!buf.opaco(x, y)) continue;
    buf.px(x, y, (x + y) % 3 === 0 ? luz(corda, -0.4) : corda);
    buf.px(x, y + 1, luz(corda, -0.35));
  }
  for (const q of postes) {
    buf.ret(q.x - 1, cy0 - 1, 3, 3, luz(corda, -0.15));
    buf.px(q.x, cy0 + 2, luz(corda, -0.4));
    buf.px(q.x + 1, cy0 + 3, luz(corda, -0.4));
  }

  // os postes do andaime, a travessa entre os dois do meio e a flâmula na cor do app
  const pau = (x: number, y0: number, y1: number) => {
    for (let y = y0; y <= y1; y++) {
      buf.px(x - 1, y, tonDe(C.madeira, 4));
      buf.px(x, y, tonDe(C.madeira, 2));
      buf.px(x + 1, y, tonDe(C.madeira, 0));
    }
    buf.ret(x - 1, y0 - 1, 3, 1, tonDe(C.madeira, 3));
  };
  postes.forEach((q, i) => pau(q.x, q.y - (i === 1 ? 16 : 8), q.y + 2));
  // as amarras da lona em cada poste
  for (const q of postes) for (let k = 0; k < 3; k++) buf.px(q.x - 1 + k, q.y + 1 + (k % 2), luz(rgb('#8a6a40'), -0.2));
  const [p1, p2] = [postes[1]!, postes[2]!];
  buf.linha(p1.x, p1.y - 4, p2.x, p2.y - 4, tonDe(C.madeira, 2));
  buf.linha(p1.x, p1.y - 3, p2.x, p2.y - 3, tonDe(C.madeira, 0));
  const flamula = rampa(cor);
  for (let k = 0; k < 11; k++) {
    const meia = Math.round(3 - (k / 11) * 3);
    const ond = Math.round(Math.sin(k / 2.2) * 1);
    for (let d = -meia; d <= meia; d++) buf.px(p1.x + 1 + k, p1.y - 11 + ond + d, tonDe(flamula, d < 0 ? 3 : 2));
  }

  // as cordas dos cantos, das pontas dos postes de fora até as estacas
  const ladoCorda = (q: { x: number; y: number }, ex: number) => {
    buf.linha(q.x, q.y + 1, ex, H - 5, luz(corda, -0.1));
    buf.ret(ex - 1, H - 7, 2, 6, tonDe(C.madeira, 2));
    buf.px(ex - 1, H - 7, tonDe(C.madeira, 4));
  };
  ladoCorda(postes[0]!, 2);
  ladoCorda(postes[postes.length - 1]!, W - 2);

  // as pedras que seguram a barra
  for (let x = 12; x < W - 12; x += 19 + Math.floor(h(x, 3, s) * 6)) {
    const y = barra(x) - 1;
    buf.elipse(x, y, 3, 2, tonDe(C.pedra, 2));
    buf.px(x - 1, y - 1, tonDe(C.pedra, 4));
    buf.px(x - 2, y, tonDe(C.pedra, 3));
  }

  // a escada encostada (à direita) e a pilha de tábuas com o balde (à esquerda)
  const ex0 = W - 30;
  const topoEscada = eave0 - 3;
  buf.linha(ex0, H - 2, ex0 + 7, topoEscada, tonDe(C.madeira, 3));
  buf.linha(ex0 + 7, H - 2, ex0 + 14, topoEscada, tonDe(C.madeira, 1));
  for (let y = H - 6; y > topoEscada + 2; y -= 6) {
    const f = (H - 2 - y) / (H - 2 - topoEscada);
    const xa = Math.round(ex0 + 7 * f);
    buf.linha(xa, y, xa + 7, y, tonDe(C.madeira, 2));
  }
  for (let k = 0; k < 3; k++) {
    const y = H - 3 - k * 3;
    const x0 = 10 + k * 3;
    buf.ret(x0, y, 30 - k * 5, 3, tonDe(C.madeira, 3 - k * 0.5));
    buf.ret(x0, y + 2, 30 - k * 5, 1, tonDe(C.madeira, 1));
    buf.px(x0 + 3, y + 1, tonDe(C.madeira, 0));
  }
  buf.ret(44, H - 8, 7, 7, tonDe(C.pedra, 2));
  buf.ret(44, H - 8, 7, 1, tonDe(C.pedra, 4));
  buf.ret(45, H - 7, 5, 1, tonDe(C.pedra, 0));

  const base = (o.y + o.h) * T;
  guardar(p, buf, o.x * T, base - H, base - 1);
  p.chao.sombra(o.x * T + W / 2 + 6, base - 2, W / 2 + 2, 5, 0.32);
}

/** Uma torre da logo: o corpo, o telhado em cone e a bandeira. */
function torreDaLogo(buf: Buf, x: number, chao: number, w: number, alto: number, telhado: RGB[], bandeira: RGB, noite: boolean): void {
  const parede = rampa('#d9b48a');
  const topo = chao - alto;
  for (let y = topo; y < chao; y++) for (let xx = 0; xx < w; xx++) buf.px(x + xx, y, tonDe(parede, xx < 2 ? 4 : xx >= w - 3 ? 1.4 : 2.8));
  // ameias
  for (let xx = 0; xx < w; xx += 4) buf.ret(x + xx, topo - 3, 2, 3, tonDe(parede, 3));
  // o cone
  const cone = Math.round(w * 1.1);
  for (let yy = 0; yy < cone; yy++) {
    const meia = ((yy + 1) / cone) * (w / 2 + 2);
    for (let xx = Math.floor(w / 2 - meia); xx <= Math.ceil(w / 2 + meia); xx++) buf.px(x + xx, topo - 3 - cone + yy, tonDe(telhado, xx < w / 2 ? 3 : 1.5));
  }
  // o mastro e a bandeira
  const mx = x + Math.floor(w / 2);
  const my = topo - 3 - cone;
  buf.ret(mx, my - 8, 1, 8, C.ferro[1]!);
  buf.ret(mx + 1, my - 8, 6, 4, bandeira);
  // janelas em seteira
  for (let y = topo + 6; y < chao - 10; y += 14) buf.ret(x + Math.floor(w / 2) - 1, y, 3, 6, noite ? C.vidroNoite : C.tinta, 1, noite);
}

/** O castelo da logo: a caixa do corpo e as cinco torres na frente (a do meio, a mais alta). */
function castelo(p: Pincel, o: Objeto, cor: string): void {
  caixa(p, o, cor, 3);
  const W = o.w * T;
  const topoTorre = 9 * T;
  const buf = new Buf(W, topoTorre + 4 * T, p.noite, p.luar);
  const chao = buf.hgt - 2;
  const laranja = rampa('#c4562e');
  const azul = rampa('#3b4a63');
  const verde = rgb('#4a8f8a');
  const lw = Math.round(W * 0.13);
  // [onde (fração da largura), altura em ladrilhos, telhado, bandeira], na ordem de trás para a frente
  const torres: [number, number, RGB[], RGB][] = [
    [0.04, 5, laranja, verde],
    [0.83, 5, azul, verde],
    [0.21, 7, laranja, laranja[2]!],
    [0.66, 7, laranja, laranja[2]!],
    [0.435, 9, laranja, laranja[2]!],
  ];
  for (const [f, alto, telhado, bandeira] of torres) torreDaLogo(buf, Math.round(W * f), chao, lw, alto * T - 2 * T, telhado, bandeira, p.noite);
  // a porta grande no meio da frente
  const px0 = W / 2 - 12;
  buf.ret(px0, chao - 26, 24, 26, tonDe(C.madeira, 1));
  buf.ret(px0 + 2, chao - 24, 20, 24, tonDe(C.madeira, 2));
  buf.ret(W / 2 - 1, chao - 24, 2, 24, tonDe(C.madeira, 0));
  guardar(p, buf, o.x * T, (o.y + o.h) * T - buf.hgt + 2, (o.y + o.h) * T);
}

/** Chapado: a porta, o retrato, o mapa, a passagem dos lados, a ponte. */
function chapado(p: Pincel, o: Objeto, cor: string): void {
  const W = o.w * T;
  const H = o.h * T;
  const buf = new Buf(W, H, p.noite, p.luar);
  const r = rampa(cor);
  const moldura = o.papel === 'retrato' || o.papel === 'mapa' ? rampa('#b8864e') : C.madeira;
  const obras = o.estado === 'obras';
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const m = Math.min(x, y, W - 1 - x, H - 1 - y);
      let c: RGB;
      if (m < 3) c = tonDe(moldura, m === 0 ? 0.5 : 3 - m * 0.5);
      else if (o.papel === 'retrato') {
        // o retrato: o fundo na cor do app, com um círculo claro (o símbolo dele, na A2)
        const dx = (x - W / 2) / (W * 0.22);
        const dy = (y - H * 0.45) / (H * 0.25);
        c = dx * dx + dy * dy <= 1 ? tonDe(r, 4) : tonDe(r, 1.2 + (1 - y / H) * 1.6);
        if (obras) c = tonDe(C.pedra, 3.4 - ((x >> 2) % 2) * 0.8 - (y > H - 6 ? 0.6 : 0)); // o pano
      } else if (o.papel === 'mapa') {
        c = tonDe(r, 3 + (h(x >> 1, y >> 1, 77) > 0.8 ? -1 : 0));
      } else if (o.app === 'aldeia') {
        // a ponte: tábuas atravessadas, com o buraco no meio
        const tabua = Math.floor(y / 5);
        c = tonDe(r, 2 + (y % 5 === 0 ? -1 : 0) + h(tabua, x >> 3, 9) * 0.6);
        if (obras && y > H * 0.38 && y < H * 0.62) c = C.agua[2]!;
      } else {
        c = tonDe(r, 1.6 + (x % 8 === 0 ? -0.8 : 0) + (y < H / 2 ? 0.4 : 0));
      }
      buf.px(x, y, c);
    }
  }
  // porta ou passagem em obras: duas tábuas em X
  if (obras && o.papel !== 'retrato' && o.app !== 'aldeia') {
    for (let k = 0; k < Math.max(W, H); k++) {
      const x1 = Math.round((k / Math.max(W, H)) * W);
      const y1 = Math.round((k / Math.max(W, H)) * H);
      buf.ret(x1 - 1, y1 - 1, 3, 3, AMBAR);
      buf.ret(W - x1 - 2, y1 - 1, 3, 3, AMBAR);
    }
  }
  guardar(p, buf, o.x * T, o.y * T, (o.y + o.h) * T - 1);
}
