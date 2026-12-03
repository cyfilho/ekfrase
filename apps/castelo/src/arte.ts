// SPDX-License-Identifier: MPL-2.0

/**
 * A arte do castelo, toda por código (DEC-P007, DEC-P038): junta o chão (`chao.ts`), os objetos com
 * altura (`objetos.ts`, `moveis.ts`) e as pessoas (`pessoas.ts`). Cada ladrilho tem 16 × 16 pixels de
 * arte. O cenário é desenhado uma vez por cena e por tema (dia = tema claro, noite = tema escuro); por
 * quadro, o jogo só copia o pedaço visível e intercala objetos e pessoas pela linha do pé.
 */
import { LUAR_DENTRO, chaoInterior, chaoPatio, T } from './chao';
import { movel } from './moveis';
import { altura, ladrilho, largura, type Cena } from './mundo';
import { arbusto, arvore, banco, barril, caixote, cerca, feno, pinheiro, placa, poco, poste, torre, type Animacao, type Pincel } from './objetos';
import { bancoDaPraca, chafariz, floreira, jardineira, lampiao, mastro } from './praca';
import { enfeitarMuralha, portal, torreao } from './muralha';
import { arcoDeRosas, arvoreDoJardim, bancoDePedra, bebedouro, bolaDeBuxo, cipreste, quadroDoMapa } from './jardim';
import { TERRENOS } from './central';
import { bloco } from './blocos';
import { estufa } from './estufa';
import { anfiteatro } from './anfiteatro';
import { casteloFora } from './castelo-fora';
import { decorarSalao, moveisDoCastelo } from './salao';
import { h } from './pixels';
import { desenharChamas, type Chama } from './fogo';

export { T };

export interface Figura {
  img: HTMLCanvasElement;
  x: number;
  y: number;
  w: number;
  h: number;
  base: number;
  /** O que muda a cada quadro por cima da figura (a água do chafariz). */
  anim?: Animacao;
}

export interface Cenario {
  chao: HTMLCanvasElement;
  /** Em ordem de desenho (pela linha do pé). */
  figuras: Figura[];
  /** Pontos da água do lago que brilham e ondulam (x, y, fase; em pixels de arte). FB-0012. */
  agua: readonly number[];
  /** As chamas pintadas no chão (arandelas, tochas da parede): desenhadas a cada quadro, logo depois do chão. */
  fogo: readonly Chama[];
  noite: boolean;
}

export function desenharCenario(cena: Cena, noite: boolean): Cenario {
  const fora = cena.tipo === 'patio';
  const chao = fora ? chaoPatio(cena, noite) : chaoInterior(cena, noite);
  // as salas do castelo central: a parede do fundo e o piso de cada uma (o Grande Hall, os corredores, os retratos)
  if (cena.estilo?.salao) decorarSalao(chao, cena);
  if (fora) {
    const m = TERRENOS.muralha;
    enfeitarMuralha(chao, cena, { x0: 27, x1: 37 }, { norte: m.norte + 1, sul: m.sul + 1 });
  }
  const p: Pincel = { chao, noite, luar: fora ? 1 : LUAR_DENTRO, sprites: [] };
  if (fora) vegetacao(p, cena);
  for (const o of cena.objetos) {
    switch (o.tipo) {
      case 'torre':
        torre(p, o);
        break;
      case 'torreao':
        torreao(p, o);
        break;
      case 'portal':
        portal(p, o);
        break;
      case 'fonte':
        chafariz(p, o);
        break;
      case 'poste':
        if (fora) lampiao(p, o);
        else poste(p, o);
        break;
      case 'banco':
        if (fora) bancoDaPraca(p, o);
        else banco(p, o);
        break;
      case 'floreira':
        floreira(p, o);
        break;
      case 'mastro':
        mastro(p, o);
        break;
      case 'jardineira':
        jardineira(p, o);
        break;
      case 'poco':
        poco(p, o);
        break;
      case 'barril':
        if (fora) barril(p, o);
        else movel(p, o, cena.id);
        break;
      case 'caixote':
        caixote(p, o);
        break;
      case 'feno':
        feno(p, o);
        break;
      case 'placa':
        if (fora && o.papel === 'mapa') quadroDoMapa(p, o);
        else placa(p, o);
        break;
      case 'arvore-jardim':
        arvoreDoJardim(p, o);
        break;
      case 'cipreste':
        cipreste(p, o);
        break;
      case 'buxo':
        bolaDeBuxo(p, o);
        break;
      case 'bebedouro':
        bebedouro(p, o);
        break;
      case 'banco-pedra':
        bancoDePedra(p, o);
        break;
      case 'arco':
        arcoDeRosas(p, o);
        break;
      case 'estufa':
        estufa(p, o);
        break;
      case 'anfiteatro':
        anfiteatro(p, o);
        break;
      case 'bloco':
        bloco(p, o);
        break;
      case 'castelo':
        casteloFora(p, o);
        break;
      case 'arbusto':
        arbusto(p, o.x * T + 8, o.y * T + T - 2, o.x * 31 + o.y);
        break;
      default:
        if (!moveisDoCastelo(p, o)) movel(p, o, cena.id);
    }
  }
  const figuras = p.sprites
    .map((s): Figura => {
      const anim = comFogo(s.anim, s.buf.fogo, s.x, s.y);
      return { img: s.buf.tela(), x: s.x, y: s.y, w: s.buf.w, h: s.buf.hgt, base: s.base, ...(anim ? { anim } : {}) };
    })
    .sort((a, b) => a.base - b.base || a.x - b.x);
  return { chao: chao.tela(), figuras, agua: chao.agua ?? [], fogo: chao.fogo ?? [], noite };
}

/** A animação do sprite mais as chamas acesas nele (`fogo.ts`), na posição dele na cena. */
function comFogo(anim: Animacao | undefined, fogo: readonly Chama[] | undefined, x: number, y: number): Animacao | undefined {
  if (!fogo?.length) return anim;
  return (c, t) => {
    anim?.(c, t);
    desenharChamas(c, fogo, x, y, t);
  };
}

/** Floresta (uma árvore por ladrilho, de copa ou pinheiro), árvores soltas e cercas. */
function vegetacao(p: Pincel, cena: Cena): void {
  for (let ty = 0; ty < altura(cena); ty++) {
    for (let tx = 0; tx < largura(cena); tx++) {
      const l = ladrilho(cena, tx, ty);
      const s = tx * 131 + ty * 17;
      if (l === 'F') {
        const r = h(tx, ty, 400);
        const cx = tx * T + 8 + (h(tx, ty, 401) - 0.5) * 9;
        const base = ty * T + 11 + h(tx, ty, 402) * 5;
        if (r < 0.36) pinheiro(p, cx, base, 30 + Math.floor(h(tx, ty, 403) * 14), s);
        else arvore(p, cx, base, 11 + h(tx, ty, 404) * 5, s);
        // arbustos na borda da mata
        if (ladrilho(cena, tx, ty + 1) !== 'F' && h(tx, ty, 405) > 0.45) arbusto(p, tx * T + 4 + h(tx, ty, 406) * 8, ty * T + T + 1, s + 1);
      } else if (l === 'a') {
        arvore(p, tx * T + 8, ty * T + T - 2, 16 + h(tx, ty, 407) * 3, s);
      } else if (l === 'x') {
        cerca(p, tx, ty, (dx, dy) => ladrilho(cena, tx + dx, ty + dy) === 'x');
      }
    }
  }
}
