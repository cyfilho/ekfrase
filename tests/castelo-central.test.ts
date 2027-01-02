// SPDX-License-Identifier: MPL-2.0
/**
 * O castelo central, etapas A1 e A2 (a planta e o jogo; DEC-P073, `docs/castelo/CASTELO-CENTRAL.md`): as cenas montadas a partir de
 * `lugares.json` têm de fechar: todo app num lugar só, toda passagem leva a uma cena que existe, todo ponto de uso e
 * toda chegada são chão livre e se alcançam a pé a partir da entrada da cena, e o castelo fica no eixo do portão.
 * A2-7: a praça do chafariz e o adro simétricos no eixo, e os dois mapas (o dos terrenos e a planta de dentro, que cresce).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APPS_DO_CASTELO, AREAS, CENAS_CENTRAIS, CONSTRUCOES, GRANDE_HALL, JARDIM, TERRENOS, cantosDaPraca, cenaDaArea, dentroDaPraca, elipseDaPraca, larguraDaArea, larguraDosRetratos } from '../apps/castelo/src/central';
import { desenharMapa, MAPA_W } from '../apps/castelo/src/mapa-arte';
import { desenharPlanta, montarPlanta, type DadosDaPlanta } from '../apps/castelo/src/mapa-dentro';
import dados from '../apps/castelo/src/lugares.json';
import { PORTA_CASTELO, QUADROS_DA_PORTA, portaAbrindo } from '../apps/castelo/src/castelo-fora';
import { niveisDeZoom, objetoPeloDesenho, quadroDaPessoa, roupaDaGuia } from '../apps/castelo/src/jogo';
import { CENAS, caminho, hallDe, ladrilho, largura, livre, naEscada, objetoEm, type Cena, type Ponto } from '../apps/castelo/src/mundo';
import { ANFITRIA, BIBLIOTECARIA, GUARDIA, QH, QW, VIAJANTE, ZELADOR, pintarPessoa, roupaDoAvatar, type Direcao, type Roupa } from '../apps/castelo/src/pessoas';
import pt from '../locales/pt-BR/castelo.json';
import en from '../locales/en/castelo.json';
import { PAGINAS_DO_SITE } from '../packages/interface/src/enderecos';

const cenaDe = (id: string): Cena | undefined => CENAS_CENTRAIS[id] ?? CENAS[id];
const alcanca = (c: Cena, de: Ponto, para: Ponto) => (de.x === para.x && de.y === para.y) || caminho(c, de, para).length > 0;

describe('o castelo central (A1, a planta)', () => {
  it('todo app mora num lugar só: numa área do castelo ou numa construção dos terrenos', () => {
    const ids = [...dados.torres, ...dados.fechadas.lugares].map((t) => t.id).sort();
    expect([...APPS_DO_CASTELO].sort()).toEqual(ids);
    expect(new Set(APPS_DO_CASTELO).size).toBe(APPS_DO_CASTELO.length);
  });

  it('as áreas: ids únicos, que não são de app nem de página do site, e uma passagem por lado do Grande Hall', () => {
    const ids = AREAS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(AREAS.map((a) => a.onde)).size).toBe(AREAS.length);
    // os endereços novos (/#/castelo, /#/castelo/<área>) não podem bater com um app nem com uma página do site
    const apps = [...dados.torres, ...dados.fechadas.lugares].map((t) => t.id);
    for (const id of [...ids, 'castelo', 'terrenos']) expect(apps.includes(id), id).toBe(false);
    for (const id of [...ids, ...CONSTRUCOES.map((c) => c.id), 'castelo', 'terrenos']) expect((PAGINAS_DO_SITE as readonly string[]).includes(id), id).toBe(false);
    // a área sem nenhum app aberto fica fechada (a escada com o cordão de veludo) e não tem cena
    for (const a of AREAS) expect(Boolean(CENAS_CENTRAIS[cenaDaArea(a.id)]), a.id).toBe(a.estado === 'aberta');
  });

  it('em toda cena: a entrada é chão livre; todo ponto de uso e toda chegada se alcançam a pé', () => {
    for (const c of Object.values(CENAS_CENTRAIS)) {
      expect(livre(c, c.inicio.x, c.inicio.y), `${c.id}: inicio`).toBe(true);
      for (const o of c.objetos) {
        if (!o.acesso) continue;
        expect(livre(c, o.acesso.x, o.acesso.y), `${c.id}/${o.id}: acesso livre`).toBe(true);
        expect(alcanca(c, c.inicio, o.acesso), `${c.id}/${o.id}: alcançável`).toBe(true);
      }
      if (c.guia) {
        const { guia, ...semGuia } = c;
        expect(livre(semGuia, guia.x, guia.y), `${c.id}: guia no chão`).toBe(true);
      }
    }
  });

  it('toda passagem leva a uma cena que existe, e chega em chão livre; a saída de cada cena também', () => {
    for (const c of Object.values(CENAS_CENTRAIS)) {
      for (const o of c.objetos) {
        if (!o.cena) continue;
        const alvo = cenaDe(o.cena);
        expect(alvo, `${c.id}/${o.id} → ${o.cena}`).toBeDefined();
        const chega = o.chegada ?? alvo!.inicio;
        expect(livre(alvo!, chega.x, chega.y), `${c.id}/${o.id}: chegada`).toBe(true);
        // e de lá dá para voltar: a saída da cena de destino existe
        if (CENAS_CENTRAIS[o.cena]) expect(alvo!.saida?.cena, `${o.cena}: saída`).toBe(c.id);
      }
      if (c.saida) {
        const alvo = cenaDe(c.saida.cena)!;
        expect(alvo, `${c.id}: saída`).toBeDefined();
        expect(livre(alvo, c.saida.chegada.x, c.saida.chegada.y), `${c.id}: chegada da saída`).toBe(true);
      }
    }
  });

  it('cada app aberto com passeio tem a porta no corredor da área dele e um retrato, os dois indo ao hall dele', () => {
    const retratos = CENAS_CENTRAIS['castelo-retratos']!;
    for (const a of AREAS.filter((x) => x.estado === 'aberta')) {
      const corredor = CENAS_CENTRAIS[cenaDaArea(a.id)]!;
      for (const app of a.apps) {
        const porta = corredor.objetos.find((o) => o.id === `porta-${app}`);
        expect(porta, `${a.id}/${app}`).toBeDefined();
        if (CENAS[hallDe(app)]) expect(porta!.cena, app).toBe(hallDe(app));
        else expect(porta!.estado, app).toBe('obras');
      }
      // a porta a mais, em obras: o corredor cresce por ali
      expect(corredor.objetos.some((o) => o.id === 'porta-obras' && o.estado === 'obras'), a.id).toBe(true);
    }
    for (const app of APPS_DO_CASTELO) {
      const r = retratos.objetos.find((o) => o.id === `retrato-${app}`);
      expect(r, app).toBeDefined();
      expect(r!.cena ?? 'obras', app).toBe(CENAS[hallDe(app)] ? hallDe(app) : 'obras');
    }
  });

  it('crescer por dentro sem mudar por fora: mais apps alargam o corredor e a sala dos retratos, e as portas cabem', () => {
    for (let n = 0; n < 12; n++) {
      expect(larguraDaArea(n + 1)).toBeGreaterThanOrEqual(larguraDaArea(n));
      expect(3 + 6 * n + 2).toBeLessThanOrEqual(larguraDaArea(n) - 1);
      expect(2 + 4 * (n - 1) + 3).toBeLessThanOrEqual(larguraDosRetratos(n) - 1);
    }
    for (const a of AREAS.filter((x) => x.estado === 'aberta')) expect(largura(CENAS_CENTRAIS[cenaDaArea(a.id)]!)).toBe(larguraDaArea(a.apps.length));
  });

  it('o castelo no eixo do portão; o Grande Hall com o mapa e a porta dos retratos', () => {
    const t = CENAS_CENTRAIS['patio']!;
    const portal = t.objetos.find((o) => o.id === 'portal')!;
    expect(TERRENOS.castelo.x + TERRENOS.castelo.w / 2).toBe(portal.x + portal.w / 2);
    expect(TERRENOS.portaDoCastelo.x + 0.5).toBe(portal.x + portal.w / 2);
    expect(t.objetos.find((o) => o.papel === 'castelo')?.cena).toBe('castelo');
    expect(t.objetos.some((o) => o.papel === 'mapa')).toBe(true);
    const g = CENAS_CENTRAIS['castelo']!;
    expect(g.objetos.some((o) => o.papel === 'mapa')).toBe(true);
    expect(g.objetos.find((o) => o.papel === 'retratos')?.cena).toBe('castelo-retratos');
    expect(largura(g)).toBe(GRANDE_HALL.L);
  });

  it('o Grande Hall (A2-3): sobe-se a escadaria a pé, o mapa se usa do patamar e os dois braços levam à mesma ala', () => {
    const g = CENAS_CENTRAIS['castelo']!;
    const L = GRANDE_HALL.lance;
    // o lance e o patamar são chão no meio da parede do fundo, e se chega a eles a partir da entrada
    for (let y = L.y; y < L.y + L.h; y++) for (let x = L.x; x < L.x + L.w; x++) expect(livre(g, x, y), `${x},${y}`).toBe(true);
    expect(alcanca(g, g.inicio, { x: L.x + 1, y: L.y })).toBe(true);
    // do patamar: o mapa no meio, e cada ponta é o pé de um braço da escada
    const mapa = g.objetos.find((o) => o.papel === 'mapa')!;
    expect(mapa.acesso).toEqual({ x: L.x + 1, y: L.y });
    expect(mapa.y + mapa.h).toBe(L.y);
    const bracos = g.objetos.filter((o) => o.tipo === 'escadaria');
    expect(bracos.map((o) => o.acesso)).toEqual([{ x: L.x, y: L.y }, { x: L.x + L.w - 1, y: L.y }]);
    expect(new Set(bracos.map((o) => o.area)).size).toBe(1);
    // a parede do fundo tem a face alta da referência, e nada de pé fica dentro dela fora da escadaria
    expect(GRANDE_HALL.fundo).toBe(11);
    for (const o of g.objetos) if (o.tipo === 'coluna' || o.tipo === 'banco-veludo' || o.tipo === 'urna') expect(o.y, o.id).toBeGreaterThanOrEqual(GRANDE_HALL.fundo);
  });

  it('o pátio É os terrenos: o jogo usa as cenas centrais, e a saída do Grande Hall volta à porta do castelo', () => {
    expect(CENAS['patio']).toBe(CENAS_CENTRAIS['patio']);
    expect(CENAS['castelo']).toBe(CENAS_CENTRAIS['castelo']);
    expect(CENAS_CENTRAIS['castelo']!.saida).toEqual({ cena: 'patio', chegada: TERRENOS.portaDoCastelo });
  });

  it('o zelador é o guia do Grande Hall, fala nos dois idiomas, e a Guardiã continua no pátio', () => {
    const g = CENAS_CENTRAIS['castelo']!;
    expect(g.guia).toBeTruthy();
    expect(roupaDaGuia(g)).toBe(ZELADOR);
    expect(roupaDaGuia(CENAS_CENTRAIS['patio']!)).toBe(GUARDIA);
    expect(roupaDaGuia(CENAS[hallDe('maker')]!)).toBe(ANFITRIA);
    for (const k of ['morador.nome', 'morador.1', 'morador.2', 'morador.3', 'mapa.abrir']) {
      expect((pt as Record<string, string>)[k], `pt ${k}`).toBeTruthy();
      expect((en as Record<string, string>)[k], `en ${k}`).toBeTruthy();
    }
    // só o Grande Hall tem guia entre as salas do castelo (os corredores e os retratos não)
    for (const c of Object.values(CENAS_CENTRAIS)) if (c.tipo === 'castelo' && c.id !== 'castelo') expect(c.guia, c.id).toBeUndefined();
  });

  it('tocar no desenho do castelo (as torres, acima do pé) leva à porta dele', () => {
    const t = CENAS_CENTRAIS['patio']!;
    const c = TERRENOS.castelo;
    for (const [x, y] of [[c.x + Math.floor(c.w / 2), 1], [c.x, c.y - 1], [c.x + c.w - 1, 3]] as const) {
      const o = objetoPeloDesenho(t, x, y);
      expect(o?.papel, `${x},${y}`).toBe('castelo');
      expect(o?.acesso).toEqual(TERRENOS.portaDoCastelo);
    }
    expect(objetoPeloDesenho(t, c.x - 1, 2)?.papel).not.toBe('castelo');
  });

  it('A2-6b: a escadaria do castelo é chão, alcançável do adro, e a soleira fica na porta; o resto do castelo segue sólido', () => {
    const t = CENAS_CENTRAIS['patio']!;
    const o = t.objetos.find((x) => x.papel === 'castelo')!;
    const e = TERRENOS.escadaDoCastelo;
    expect(o.escada).toEqual(e);
    // a escadaria cabe no castelo, no eixo da porta, e chega ao pé dele (o adro)
    expect(e.x + e.w / 2).toBe(TERRENOS.portaDoCastelo.x + 0.5);
    expect(e.y + e.h).toBe(o.y + o.h);
    for (let y = e.y; y < e.y + e.h; y++) {
      for (let x = e.x; x < e.x + e.w; x++) {
        expect(livre(t, x, y), `${x},${y}`).toBe(true);
        expect(naEscada(o, x, y)).toBe(true);
        expect(objetoEm(t, x, y), `${x},${y}`).toBeUndefined();
      }
    }
    // do portão sobe-se até a soleira; o lado da escada e a porta (acima da soleira) não são chão
    expect(alcanca(t, t.inicio, { x: TERRENOS.portaDoCastelo.x, y: e.y })).toBe(true);
    expect(livre(t, e.x - 1, e.y)).toBe(false);
    expect(livre(t, e.x + e.w, e.y + 1)).toBe(false);
    expect(livre(t, TERRENOS.portaDoCastelo.x, e.y - 1)).toBe(false);
    // a porta da escada é a do castelo: o desenho dela usa o mesmo vão
    expect(PORTA_CASTELO.soleira).toBeLessThan(e.h * 16 + 4);
  });

  it('A2-6b: a porta abre em quadros, com as folhas cada vez mais estreitas e o Grande Hall aceso entre elas', () => {
    const meio = (q: number) => {
      const b = portaAbrindo(false, 1, q);
      const y = b.hgt - 14;
      const i = (y * b.w + b.w / 2 + 4) * 4;
      return [b.d[i]!, b.d[i + 1]!, b.d[i + 2]!];
    };
    // no quadro 1 só há uma fresta no meio (a 4 px dele ainda é a folha); aberta, ali é a luz quente do salão
    const aberta = meio(QUADROS_DA_PORTA);
    expect(aberta[0]).toBeGreaterThan(150);
    expect(meio(1)[0]).toBeLessThan(aberta[0]!);
  });

  it('A2-6b: os níveis de zoom descem de 1 em 1 (pixel nítido) até a cena caber; se nem 1 cabe, o último é o exato', () => {
    expect(niveisDeZoom(3, 1.14)).toEqual([3, 2, 1]);
    expect(niveisDeZoom(2, 0.7)).toEqual([2, 1, 0.7]);
    expect(niveisDeZoom(6, 2.4)).toEqual([6, 5, 4, 3, 2]);
    // a cena já cabe no de sempre: um nível só (os botões não mudam nada)
    expect(niveisDeZoom(3, 4)).toEqual([3]);
    for (const k of ['zoom.mais', 'zoom.menos']) {
      expect((pt as Record<string, string>)[k], `pt ${k}`).toBeTruthy();
      expect((en as Record<string, string>)[k], `en ${k}`).toBeTruthy();
    }
  });

  it('os 6 quadros: andar 1-2-3-4, respirar parado (0 e 5); com menos movimento, sem balanço (2, 4, 5)', () => {
    expect([0, 1, 2, 3, 4].map((p) => quadroDaPessoa(false, p, 0, true))).toEqual([1, 2, 3, 4, 1]);
    expect([0, 1, 2, 3].map((p) => quadroDaPessoa(false, p, 0, false))).toEqual([1, 0, 3, 0]);
    const parado = Array.from({ length: 48 }, (_, i) => quadroDaPessoa(true, 0, i * 0.1, true));
    expect(new Set(parado)).toEqual(new Set([0, 5]));
    const quieto = Array.from({ length: 48 }, (_, i) => quadroDaPessoa(true, 0, i * 0.1, false));
    expect(new Set(quieto)).toEqual(new Set([0]));
    for (let p = 0; p < 8; p++) expect([2, 4, 5]).not.toContain(quadroDaPessoa(false, p, p, false));
  });
});

describe('as pessoas (A2-5, desenhadas lado a lado com personagens-*.png)', () => {
  const PENTEADOS = ['curto', 'longo', 'coque', 'cacheado', 'raspado'] as const;
  const CHAPEUS = ['nenhum', 'capuz', 'bruxo', 'boina'] as const;
  const roupas: Roupa[] = [VIAJANTE, GUARDIA, ANFITRIA, BIBLIOTECARIA, ZELADOR];
  for (const penteado of PENTEADOS)
    for (const chapeu of CHAPEUS)
      for (const traje of ['tunica', 'vestido'] as const)
        roupas.push(roupaDoAvatar({ penteado, chapeu, traje, ...(traje === 'tunica' ? { capa: '#8f3a2a' } : {}), barba: penteado === 'curto', oculos: chapeu === 'boina' }));

  it('cada pessoa e cada combinação da conta: uma figura só (nenhum pixel solto), alta, com os pés no chão, nos 24 quadros', () => {
    for (const r of roupas) {
      for (let d = 0; d < 4; d++) {
        for (let q = 0; q < 6; q++) {
          const b = pintarPessoa(r, d as Direcao, q);
          const cheio = (x: number, y: number) => x >= 0 && y >= 0 && x < QW && y < QH && b.d[(y * QW + x) * 4 + 3]! > 0;
          let total = 0;
          let topo = QH;
          let pe = 0;
          let inicio = -1;
          for (let i = 0; i < QW * QH; i++) {
            if (!cheio(i % QW, Math.floor(i / QW))) continue;
            total++;
            topo = Math.min(topo, Math.floor(i / QW));
            pe = Math.max(pe, Math.floor(i / QW));
            if (inicio < 0) inicio = i;
          }
          // tudo ligado (8 vizinhos) a partir do primeiro ponto
          const visto = new Uint8Array(QW * QH);
          const pilha = [inicio];
          visto[inicio] = 1;
          let ligados = 0;
          while (pilha.length) {
            const i = pilha.pop()!;
            ligados++;
            const x = i % QW;
            const y = Math.floor(i / QW);
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) {
                const j = (y + dy) * QW + x + dx;
                if (cheio(x + dx, y + dy) && !visto[j]) {
                  visto[j] = 1;
                  pilha.push(j);
                }
              }
          }
          const quem = `${JSON.stringify(r).slice(0, 60)} d${d} q${q}`;
          expect(ligados, quem).toBe(total);
          expect(pe, quem).toBeGreaterThanOrEqual(46);
          expect(pe - topo, quem).toBeGreaterThanOrEqual(40);
        }
      }
    }
  });
});

describe('A2-7: a praça do chafariz, o adro e os dois mapas', () => {
  const t = CENAS_CENTRAIS['patio']!;
  const eixo = TERRENOS.portaDoCastelo.x + 0.5;

  it('o chafariz no meio da praça redonda, no eixo do portão e do castelo, e dá para dar a volta nele', () => {
    const e = elipseDaPraca();
    expect(e.cx).toBe(eixo);
    const f = t.objetos.find((o) => o.tipo === 'fonte')!;
    expect(f.x + f.w / 2).toBe(e.cx);
    expect(f.y + f.h / 2).toBe(e.cy);
    // a volta no chafariz: em cima, embaixo e dos lados é chão, e tudo se alcança do portão
    for (const p of [
      { x: 32, y: f.y - 1 },
      { x: 32, y: f.y + f.h },
      { x: f.x - 1, y: f.y + 1 },
      { x: f.x + f.w, y: f.y + 1 },
    ]) {
      expect(livre(t, p.x, p.y), `${p.x},${p.y}`).toBe(true);
      expect(alcanca(t, t.inicio, p), `${p.x},${p.y}`).toBe(true);
    }
    // a avenida liga a praça ao portão e a faixa liga a praça ao adro (o caminho reto pelo eixo)
    for (let y = TERRENOS.faixa.y; y < TERRENOS.muralha.sul; y++) if (y < f.y || y >= f.y + f.h) expect(livre(t, 32, y), `32,${y}`).toBe(true);
    expect(dentroDaPraca(e.cx, e.cy)).toBe(true);
    expect(dentroDaPraca(e.cx + e.rx + 0.5, e.cy)).toBe(false);
  });

  it('A2-8: os jardins são espelhos um do outro, os caminhos se andam e nenhum enfeite fica em cima de sebe ou canteiro', () => {
    const J = JARDIM;
    // o chão: o do leste é o espelho do do oeste, ladrilho a ladrilho (com os canteiros dos cantos da praça)
    const sem = (l: string) => (l === 'b' ? 'g' : l); // a grama florida cai onde o ruído quer
    for (let y = J.y - 1; y <= J.y + J.h; y++) {
      for (let x = J.x; x < 32; x++) expect(sem(ladrilho(t, TERRENOS.L - x, y)), `${x},${y}`).toBe(sem(ladrilho(t, x, y)));
    }
    // as aberturas da sebe (a de cima, sob o arco, e a de baixo), o pátio da árvore e o caminho de saibro se alcançam
    for (const lado of [0, 1]) {
      const x = (rx: number) => (lado ? TERRENOS.L - J.x - rx : J.x + rx);
      for (const [rx, ry] of [[6, 0], [7, 0], [6, 10], [7, 10], [6, 4], [2, 6], [11, 6], [5, 7]] as const) {
        expect(livre(t, x(rx), J.y + ry), `${x(rx)},${J.y + ry}`).toBe(true);
        expect(alcanca(t, t.inicio, { x: x(rx), y: J.y + ry }), `${x(rx)},${J.y + ry}`).toBe(true);
      }
    }
    // os canteiros chegam até a praça: a coluna entre a sebe e a praça é canteiro, e os cantos também
    for (let y = J.y; y < J.y + J.h; y++) expect(ladrilho(t, J.x + J.w, y)).toBe('k');
    expect(cantosDaPraca().length).toBeGreaterThan(J.h + 10);
    // nenhum enfeite com pé em cima de sebe, canteiro ou árvore
    for (const o of t.objetos) {
      if (o.tipo === 'castelo' || o.tipo === 'bloco') continue;
      for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) expect('hka'.includes(ladrilho(t, x, y)), `${o.id} em ${x},${y}`).toBe(false);
    }
  });

  it('a praça e o adro são simétricos no eixo: cada enfeite tem o par do outro lado', () => {
    const tipos = new Set(['fonte', 'poste', 'banco', 'floreira', 'mastro', 'jardineira', 'arvore-jardim', 'cipreste', 'buxo', 'bebedouro', 'banco-pedra', 'arco']);
    const dentro = t.objetos.filter((o) => tipos.has(o.tipo) && o.y >= TERRENOS.portaDoCastelo.y && o.y < TERRENOS.muralha.sul);
    expect(dentro.length).toBeGreaterThan(20);
    for (const o of dentro) {
      const par = dentro.find((q) => q.tipo === o.tipo && q.y === o.y && q.w === o.w && q.h === o.h && q.x === 2 * eixo - o.x - o.w);
      expect(par, `o par de ${o.id}`).toBeTruthy();
    }
  });

  it('o mapa dos terrenos é um desenho só (sem versão de noite)', () => {
    expect(desenharMapa.length).toBeLessThanOrEqual(1);
    expect(desenharMapa().w).toBe(MAPA_W);
  });

  it('a planta de dentro sai dos dados: uma porta por app em cada ala (mais a em obras), e cresce com os apps', () => {
    const app = (id: string) => ({ id, cor: '#888888', aberta: true });
    const dados: DadosDaPlanta = {
      areas: AREAS.map((a) => ({ id: a.id, onde: a.onde, cor: a.estandarte, aberta: a.estado === 'aberta', apps: a.apps.map(app) })),
      retratos: APPS_DO_CASTELO.map(app),
    };
    const p = montarPlanta(dados);
    expect(p.pecas.map((x) => x.id)).toEqual(expect.arrayContaining(['hall', 'retratos', ...AREAS.map((a) => `area:${a.id}`)]));
    for (const a of AREAS) for (const id of a.apps) expect(p.pecas.some((x) => x.id === `app:${id}`), id).toBe(true);
    for (const ala of p.geo.alas) expect(ala.portas.length).toBe(ala.area.apps.length + 1);
    // tudo dentro do papel
    for (const x of p.pecas) {
      const [x0, y0, w, hh] = x.caixa;
      expect(x0 >= 0 && y0 >= 0 && x0 + w <= p.w && y0 + hh <= p.h, x.id).toBe(true);
    }
    // um app novo na maior ala: uma porta a mais e o papel alarga
    const maior = [...dados.areas].filter((a) => a.onde === 'oeste' || a.onde === 'leste').sort((a, b) => b.apps.length - a.apps.length)[0]!;
    const mais: DadosDaPlanta = { ...dados, areas: dados.areas.map((a) => (a === maior ? { ...a, apps: [...a.apps, app('novo')] } : a)) };
    const p2 = montarPlanta(mais);
    expect(p2.w).toBeGreaterThan(p.w);
    expect(p2.pecas.some((x) => x.id === 'app:novo')).toBe(true);
    const b = desenharPlanta(p2);
    expect([b.w, b.hgt]).toEqual([p2.w, p2.h]);
    expect(b.noite).toBe(false);
  });
});

describe('só o que existe (RN-1, DEC-P111)', () => {
  it('nenhum texto do castelo nem da casca comum cita um app que não existe', () => {
    const fora = /\b(aqy|tutti|aldeia|persis|ekfrase books)\b|the village/i;
    for (const idioma of ['pt-BR', 'en']) {
      for (const arquivo of ['castelo', 'nucleo']) {
        const textos = JSON.parse(readFileSync(new URL(`../locales/${idioma}/${arquivo}.json`, import.meta.url), 'utf8')) as Record<string, string>;
        for (const [chave, texto] of Object.entries(textos)) expect(fora.test(texto), `${idioma}/${arquivo}: ${chave}`).toBe(false);
      }
    }
  });

  it('lugar fechado não tem nome de app: nem texto próprio, nem cena, nem hall', () => {
    for (const { id } of dados.fechadas.lugares) {
      expect(dados.torres.some((t) => t.id === id), id).toBe(false);
      expect(CENAS[hallDe(id)], id).toBeUndefined();
      expect((pt as Record<string, string>)[`lugar.${id}.texto`], id).toBeUndefined();
    }
  });
});
