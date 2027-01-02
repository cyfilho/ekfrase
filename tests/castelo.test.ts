// SPDX-License-Identifier: MPL-2.0
/**
 * O castelo: toda torre tem nome e texto nos idiomas; torre aberta leva a uma cena ou a um app; em
 * cada cena, de onde a pessoa chega dá para alcançar todo objeto que se usa e a saída; os objetos das
 * salas têm nome e texto; o hall tem a anfitriã, o balcão e a porta das salas (o da Biblioteca, duas:
 * o acervo e uma fechada, só decoração); a Biblioteca tem uma estante por classe da CDD com livros; nenhuma
 * árvore, poste ou arbusto fica na frente do nome de um tapete.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CLASSES_CDD } from '../packages/interface/src/acervo';
import { portaDoApp } from '../apps/castelo/src/central';
import { CENAS, CLASSES_DO_ACERVO, TORRES, altura, caminho, formasDe, hallDe, ladrilho, largura, montarBiblioteca } from '../apps/castelo/src/mundo';
import { pastasDeLivros } from '../scripts/biblioteca';
import { PAGINAS_LEGAIS, SECOES } from '../apps/castelo/src/legal';
import { APPS_MELHORES, CHAVES_DIAG, FASES, FUNDACAO, LIMITES, NAO_SERA, PILARES } from '../apps/castelo/src/futuro';
import { ENTRADA_A, escalaDaEntrada, escalaDaEntradaDesktop } from '../apps/castelo/src/entrada';
import { LINKS } from '../packages/interface/src/config';

const raiz = fileURLToPath(new URL('../', import.meta.url));
const pt = JSON.parse(readFileSync(join(raiz, 'locales', 'pt-BR', 'castelo.json'), 'utf8')) as Record<string, string>;

describe('páginas do rodapé (FB-0025)', () => {
  for (const idioma of ['pt-BR', 'en']) {
    it(`${idioma}: Sobre, Contato, Privacidade e Termos têm título, introdução e todas as seções`, () => {
      const m = JSON.parse(readFileSync(join(raiz, 'locales', idioma, 'castelo.json'), 'utf8')) as Record<string, string>;
      for (const p of PAGINAS_LEGAIS) {
        expect(m[`legal.${p}.titulo`], `${p} titulo`).toBeTruthy();
        expect(m[`legal.${p}.intro`], `${p} intro`).toBeTruthy();
        for (let n = 1; n <= SECOES[p]; n++) {
          expect(m[`legal.${p}.${n}.t`], `${p} ${n} t`).toBeTruthy();
          expect(m[`legal.${p}.${n}.p`], `${p} ${n} p`).toBeTruthy();
        }
        expect(m[`legal.${p}.${SECOES[p] + 1}.t`], `${p} tem seção sobrando`).toBeUndefined();
      }
    });
  }
  it('o contato e o responsável pelos dados estão nas páginas', () => {
    const m = JSON.parse(readFileSync(join(raiz, 'locales', 'pt-BR', 'castelo.json'), 'utf8')) as Record<string, string>;
    expect(m['legal.contato.1.p']).toContain('cyfilho@gmail.com');
    expect(m['legal.privacidade.1.p']).toContain('Alcy Pereira Dutra Filho');
    expect(m['legal.sobre.3.p']).toContain(LINKS.codigo);
  });
});

describe('página Para onde vamos (/futuro)', () => {
  for (const idioma of ['pt-BR', 'en']) {
    it(`${idioma}: todos os blocos, pilares, fases e limites têm textos e não há sobras`, () => {
      const m = JSON.parse(readFileSync(join(raiz, 'locales', idioma, 'castelo.json'), 'utf8')) as Record<string, string>;
      const n = JSON.parse(readFileSync(join(raiz, 'locales', idioma, 'nucleo.json'), 'utf8')) as Record<string, string>;
      expect(n['rodape.futuro']).toBeTruthy();
      for (const k of ['titulo', 'intro', 'atualizado', 'hoje.t', 'hoje.p', 'apps.t', 'apps.p', 'pilares.t', 'pilares.p', 'fases.t', 'fases.p', 'nao.t', 'limites.t', 'limites.p', 'links.t', 'links.arquitetura', 'links.servidor', 'links.conferir', 'links.forum']) {
        expect(m[`futuro.${k}`], `futuro.${k}`).toBeTruthy();
      }
      for (let i = 1; i <= FUNDACAO; i++) expect(m[`futuro.hoje.${i}`], `hoje.${i}`).toBeTruthy();
      expect(m[`futuro.hoje.${FUNDACAO + 1}`]).toBeUndefined();
      for (let i = 1; i <= APPS_MELHORES; i++) {
        expect(m[`futuro.app.${i}.t`], `app.${i}.t`).toBeTruthy();
        expect(m[`futuro.app.${i}.p`], `app.${i}.p`).toBeTruthy();
      }
      expect(m[`futuro.app.${APPS_MELHORES + 1}.t`]).toBeUndefined();
      for (let i = 1; i <= NAO_SERA; i++) expect(m[`futuro.nao.${i}`], `nao.${i}`).toBeTruthy();
      expect(m[`futuro.nao.${NAO_SERA + 1}`]).toBeUndefined();
      for (let i = 1; i <= PILARES; i++) {
        expect(m[`futuro.pilar.${i}.t`], `pilar.${i}.t`).toBeTruthy();
        expect(m[`futuro.pilar.${i}.p`], `pilar.${i}.p`).toBeTruthy();
      }
      expect(m[`futuro.pilar.${PILARES + 1}.t`]).toBeUndefined();
      for (let i = 1; i <= FASES; i++) {
        expect(m[`futuro.fase.${i}.etiqueta`], `fase.${i}.etiqueta`).toBeTruthy();
        expect(m[`futuro.fase.${i}.t`], `fase.${i}.t`).toBeTruthy();
        expect(m[`futuro.fase.${i}.p`], `fase.${i}.p`).toBeTruthy();
      }
      expect(m[`futuro.fase.${FASES + 1}.t`]).toBeUndefined();
      for (let i = 1; i <= LIMITES; i++) expect(m[`futuro.limite.${i}`], `limite.${i}`).toBeTruthy();
      expect(m[`futuro.limite.${LIMITES + 1}`]).toBeUndefined();
      for (const k of CHAVES_DIAG) expect(m[`futuro.${k}`], `futuro.${k}`).toBeTruthy();
    });
  }
});

describe('castelo', () => {
  it('toda torre tem nome e texto; aberta leva a uma cena que existe ou a um app', () => {
    for (const t of TORRES) {
      expect(pt[`lugar.${t.id}.nome`], t.id).toBeTruthy();
      expect(pt[`lugar.${t.id}.texto`], t.id).toBeTruthy();
      if (t.estado === 'aberta') expect(Boolean(t.cena && CENAS[t.cena]) || /^\/[a-z-]+\/$/.test(t.endereco ?? ''), t.id).toBe(true);
    }
  });

  it('o hall de cada torre com interior: anfitriã que fala, balcão (baixar) e porta que leva às salas', () => {
    for (const c of Object.values(CENAS).filter((x) => x.tipo === 'hall')) {
      expect(c.guia, c.id).toBeTruthy();
      expect(pt[`hall.${c.app}.guia.1`], c.id).toBeTruthy();
      expect(pt[`hall.${c.app}.guia.2`], c.id).toBeTruthy();
      expect(c.objetos.some((o) => o.papel === 'baixar'), c.id).toBe(true);
      const porta = c.objetos.find((o) => o.papel === 'salas');
      expect(porta?.cena && CENAS[porta.cena]?.tipo, c.id).toBe('salas');
      expect(CENAS[porta!.cena!]!.saida!.cena).toBe(c.id);
      // a saída do hall volta à porta do app no corredor da área dele (o castelo central)
      expect(c.saida, c.id).toEqual(portaDoApp(c.app!));
    }
    for (const t of TORRES.filter((x) => x.cena)) expect(t.cena).toBe(CENAS[hallDe(t.id)] ? hallDe(t.id) : t.id);
  });

  it('o balcão do Writer leva às páginas do computador (o Motor, X12-5) e do Writer OS, e o modo normal ao início', () => {
    expect(formasDe('writer')).toEqual({ inicio: '/writer/', computador: '/desktop', pendrive: '/writer/os' });
    expect(pt['hall.balcao.texto_pendrive']).toBeTruthy();
  });

  it('o hall da Biblioteca: a porta do acervo (livre) e uma fechada (só decoração), com nome e texto', () => {
    const h = CENAS[hallDe('biblioteca')]!;
    const portas = h.objetos.filter((o) => o.tipo === 'portao');
    expect(portas.map((o) => o.porta)).toEqual(['biblioteca', 'fechada']);
    const [acervo, fechada] = portas as [(typeof portas)[0], (typeof portas)[0]];
    expect(acervo.cena).toBe('biblioteca');
    expect(CENAS['biblioteca']!.livre).toBe(true);
    expect(acervo.estado).not.toBe('obras');
    expect(fechada.estado).toBe('obras');
    expect(fechada.cena).toBeUndefined();
    for (const o of portas) {
      expect(pt[`porta.${o.porta}.nome`], o.id).toBeTruthy();
      expect(pt[`porta.${o.porta}.texto`], o.id).toBeTruthy();
    }
    expect(pt['porta.biblioteca.entrar']).toBeTruthy();
    // sair do acervo volta ao hall, na frente da porta dele
    expect(CENAS['biblioteca']!.saida).toEqual({ cena: h.id, chegada: acervo.acesso });
  });

  it('a Biblioteca: sala livre (sem login), uma estante por classe da CDD e a bibliotecária', () => {
    const b = CENAS['biblioteca']!;
    expect(b.livre).toBe(true);
    expect(b.guia).toBeTruthy();
    expect(b.saida?.cena).toBe(hallDe('biblioteca'));
    expect(b.objetos.some((o) => o.papel === 'bibliotecaria')).toBe(true);
    // já nasce só com as classes que têm livros em biblioteca/ (hoje 100 e 800), sem esperar o catálogo
    const cdds = pastasDeLivros().map((p) => (JSON.parse(readFileSync(join(raiz, 'biblioteca', ...p.split('/'), 'livro.json'), 'utf8')) as { cdd: string }).cdd);
    const esperadas = CLASSES_CDD.filter((c) => cdds.some((cdd) => cdd[0] === c[0]));
    expect(esperadas.length).toBeGreaterThan(0);
    expect(CLASSES_DO_ACERVO).toEqual(esperadas);
    expect(b.objetos.filter((o) => o.papel === 'estante').map((o) => o.classe)).toEqual(esperadas);
  });

  it('a Biblioteca cresce com o acervo: só as estantes das classes com livros, e dá para chegar a todas', () => {
    for (let n = 1; n <= CLASSES_CDD.length; n++) {
      const cats = CLASSES_CDD.slice(0, n);
      const b = montarBiblioteca(cats);
      const estantes = b.objetos.filter((o) => o.papel === 'estante');
      expect(estantes.map((o) => o.classe)).toEqual([...cats]);
      expect(largura(b) % 2, `largura par (a porta fica no meio) com ${n}`).toBe(0);
      if (n > 1) expect(largura(b)).toBeGreaterThanOrEqual(largura(montarBiblioteca(CLASSES_CDD.slice(0, n - 1))));
      for (const o of b.objetos) {
        if (!o.acesso) continue;
        expect(caminho(b, b.inicio, o.acesso).length > 0 || (o.acesso.x === b.inicio.x && o.acesso.y === b.inicio.y), `${n} classes: ${o.id}`).toBe(true);
      }
      // nenhum objeto em cima de outro
      const ocupado = new Set<string>();
      for (const o of b.objetos) {
        for (let y = o.y; y < o.y + o.h; y++) {
          for (let x = o.x; x < o.x + o.w; x++) {
            expect(ocupado.has(`${x},${y}`), `${n} classes: ${o.id} em ${x},${y}`).toBe(false);
            ocupado.add(`${x},${y}`);
          }
        }
      }
    }
    expect(pt['obj.biblioteca.aviso.texto']).toBeTruthy();
  });

  it('nenhuma árvore, poste ou arbusto fica na frente do tapete de uma torre', () => {
    const patio = CENAS['patio']!;
    // o que tem altura e fica até 4 fileiras abaixo do tapete cobre o nome dele (a copa da árvore
    // passa 2 colunas para os lados)
    const altos = new Set(['poste', 'placa', 'poco', 'fonte']); // banco, feno e arbusto são baixos
    // só as torres que estão no pátio (no castelo central, A2, os apps moram dentro do castelo e as torres saíram
    // dos terrenos: os dados antigos de `TORRES` não têm mais tapete aqui)
    for (const t of TORRES.filter((x) => patio.objetos.some((o) => o.tipo === 'torre' && o.id === x.id))) {
      const tap = t.acesso!;
      for (let y = tap.y + 1; y <= tap.y + 4; y++) {
        for (let x = tap.x - 2; x <= tap.x + 2; x++) {
          // a copa mais alta tem 59 px: árvore até 3 fileiras abaixo alcança o tapete
          if (y <= tap.y + 3) expect(ladrilho(patio, x, y), `árvore em ${x},${y} cobre o tapete de ${t.id}`).not.toBe('a');
          // poste, arbusto, banco, fonte (até 2 ladrilhos de altura): contam pelo PÉ, nas 3 colunas do tapete
          const o =
            Math.abs(x - tap.x) > 1 || y > tap.y + 2
              ? undefined
              : patio.objetos.find((q) => altos.has(q.tipo) && x >= q.x && x < q.x + q.w && y === q.y + q.h - 1);
          expect(o?.id, `${o?.id} cobre o tapete de ${t.id}`).toBeUndefined();
        }
      }
    }
  });

  for (const cena of Object.values(CENAS)) {
    it(`cena "${cena.id}": dá para chegar a todo objeto usável${cena.saida ? ' e à saída' : ''}`, () => {
      for (const o of cena.objetos) {
        if (!o.acesso) continue;
        const ok = (o.acesso.x === cena.inicio.x && o.acesso.y === cena.inicio.y) || caminho(cena, cena.inicio, o.acesso).length > 0;
        expect(ok, `${cena.id}/${o.id}`).toBe(true);
        // estante e balcão da Biblioteca têm conversa própria (os textos são da Biblioteca)
        if (cena.tipo === 'salas' && !o.papel) {
          expect(pt[`obj.${cena.id}.${o.id}.nome`], `${cena.id}/${o.id}`).toBeTruthy();
          expect(pt[`obj.${cena.id}.${o.id}.texto`], `${cena.id}/${o.id}`).toBeTruthy();
          expect(pt[`obj.${cena.id}.${o.id}.abrir`], `${cena.id}/${o.id}`).toBeTruthy();
        }
      }
      if (cena.saida) {
        const saidas: { x: number; y: number }[] = [];
        for (let y = 0; y < altura(cena); y++) for (let x = 0; x < largura(cena); x++) if (ladrilho(cena, x, y) === 'e') saidas.push({ x, y });
        expect(saidas.length).toBeGreaterThan(0);
        expect(caminho(cena, cena.inicio, saidas[0]!).length).toBeGreaterThan(0);
      }
    });
  }
});

describe('a entrada (PI-1: o portão novo na página inicial)', () => {
  it('no celular, 2 px de tela por pixel de arte: o portão inteiro (176 px de arte) cabe em 360 px', () => {
    for (const [w, h] of [[360, 640], [412, 915], [768, 1024], [1280, 800], [1440, 900], [1920, 950]] as const) expect(escalaDaEntrada(w, h)).toBe(2);
    expect(360 / escalaDaEntrada(360, 640)).toBeGreaterThanOrEqual(176);
  });
  it('mais de 2 px por pixel de arte só em tela grande e alta: a arte até ~62% da janela e a muralha inteira cabendo', () => {
    expect(escalaDaEntrada(2560, 1400)).toBeGreaterThan(2);
    expect(escalaDaEntrada(2560, 900)).toBe(2);
    for (const [w, h] of [[1700, 1000], [2560, 1400], [3840, 2000]] as const) {
      const s = escalaDaEntrada(w, h);
      expect(s * ENTRADA_A).toBeLessThanOrEqual(h * 0.62);
      expect(w / s).toBeGreaterThanOrEqual(560);
    }
  });
  it('no Ekfrase Desktop (D3), a entrada em tela cheia mantém a muralha inteira e >= 300 px de arte na altura', () => {
    expect(escalaDaEntradaDesktop(1280, 780)).toBe(2);
    expect(escalaDaEntradaDesktop(1349, 636)).toBe(2);
    expect(escalaDaEntradaDesktop(1920, 980)).toBe(3);
    expect(escalaDaEntradaDesktop(2560, 1340)).toBe(4);
    expect(escalaDaEntradaDesktop(2560, 820)).toBe(2);
    for (const [w, h] of [[1280, 780], [1920, 980], [2560, 1340], [3840, 2040]] as const) {
      const s = escalaDaEntradaDesktop(w, h);
      expect(w / s).toBeGreaterThanOrEqual(560);
      expect(h / s).toBeGreaterThanOrEqual(300);
    }
  });
});
