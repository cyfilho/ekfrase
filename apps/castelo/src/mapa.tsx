// SPDX-License-Identifier: MPL-2.0

/**
 * OS MAPAS DO CASTELO (DEC-P073, `docs/castelo/CASTELO-CENTRAL.md` §1.2 e §1.4; pedido do Alcy em 20/11): dois
 * pergaminhos, cada um no seu lugar.
 * - `fora`, o MAPA DOS TERRENOS (a placa dos jardins): o desenho de `mapa-arte.ts` (o castelo, os jardins, a estufa, o
 *   anfiteatro, a ponte e as casas além do rio); o castelo inteiro leva ao Grande Hall.
 * - `dentro`, o MAPA DO CASTELO POR DENTRO (a última fala do zelador e o mapa do patamar do Grande Hall): a planta de
 *   `mapa-dentro.ts`, montada dos dados (o Grande Hall, as alas com uma porta por app, os retratos, a torre e a ala do
 *   fundo). App ou área nova nos dados = aparece sozinha, e o papel alarga.
 * Em cima, o DESENHO (pixel art ampliada por inteiro); por cima dele, as caixas que se tocam (SVG, só para o ponteiro) e
 * os rótulos, que são botões de verdade (o teclado e o leitor de tela andam por eles). Embaixo, a mesma coisa em lista.
 * Nenhum dos dois tem versão de noite: o mapa é um desenho.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { APPS_DO_CASTELO, AREAS, CONSTRUCOES, cenaDaArea, corDoApp, estadoDoApp, hallDe, type Area } from './central';
import { LUGARES_DO_MAPA, MAPA_H, MAPA_W, desenharMapa, type CoresDoMapa, type LugarDoMapa } from './mapa-arte';
import { desenharPlanta, montarPlanta, type DadosDaPlanta } from './mapa-dentro';
import { CENAS } from './mundo';

type T = (k: string, v?: Readonly<Record<string, string | number>>) => string;

export type QualMapa = 'fora' | 'dentro';

interface Props {
  t: T;
  nomeApp: (id: string) => string;
  /** Vai a uma cena (pelo endereço). */
  ir: (cena: string) => void;
  fechar: () => void;
  qual: QualMapa;
}

/** A cena de um app, se dá para ir até ela: o hall (ou a sala livre). */
const cenaDoApp = (app: string): string | null => (estadoDoApp(app) === 'aberta' ? (CENAS[hallDe(app)] ? hallDe(app) : CENAS[app] ? app : null) : null);
const cenaDaAreaAberta = (a: Area): string | null => (a.estado === 'aberta' && CENAS[cenaDaArea(a.id)] ? cenaDaArea(a.id) : null);

/** Os apps da área que existem (os outros lugares dela são só decoração, sem nome). */
const abertosDa = (a: Area): readonly string[] => a.apps.filter((x) => estadoDoApp(x) === 'aberta');

const COR_HALL = '#d9a441';
const COR_RETRATOS = '#8a6aa8';

type Caixa = readonly [number, number, number, number];

/** Um lugar do mapa que se toca: as caixas, o rótulo (se tiver) e aonde leva (nulo = não abre: só decoração). */
interface Alvo {
  id: string;
  nome: string;
  cena: string | null;
  caixas: readonly Caixa[];
  rotulo?: readonly [number, number];
}

/** Os dados da planta de dentro, tirados de `lugares.json` (as áreas, os apps, os retratos). */
function dadosDaPlanta(): DadosDaPlanta {
  const app = (id: string) => ({ id, cor: corDoApp(id), aberta: estadoDoApp(id) === 'aberta' });
  return {
    areas: AREAS.map((a) => ({ id: a.id, onde: a.onde, cor: a.estandarte, aberta: a.estado === 'aberta', apps: a.apps.map(app) })),
    retratos: APPS_DO_CASTELO.map(app),
  };
}

/** O rótulo em uma ou duas linhas (nome de mais de duas palavras quebra no meio). */
function linhas(nome: string): string[] {
  const p = nome.split(' ');
  if (p.length <= 2) return [nome];
  const m = Math.ceil(p.length / 2);
  return [p.slice(0, m).join(' '), p.slice(m).join(' ')];
}

/**
 * A ampliação do desenho: por inteiro (pixel nítido), nunca menos de 2× (os rótulos legíveis). Numa tela mais estreita
 * (o celular), o mapa desliza de lado dentro do quadro (a página não rola) e abre com `meio` no meio.
 */
function useAmpliacao(caixa: { current: HTMLDivElement | null }, largura: number, meio: number): number {
  const [k, setK] = useState(2);
  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const medir = () => {
      const k = Math.max(2, Math.min(3, Math.floor(el.clientWidth / largura)));
      setK(k);
      el.scrollLeft = meio * k - el.clientWidth / 2;
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [largura, meio]);
  return k;
}

export function MapaDoCastelo({ t, nomeApp, ir, fechar, qual }: Props) {
  const fora = qual === 'fora';
  const nomeArea = (a: Area) => t(`castelo.area.${a.id}.nome`);
  const nomeConstrucao = (id: string) => t(`castelo.construcao.${id}.nome`);

  // o desenho e os lugares que se tocam (as caixas de trás primeiro: as da frente ganham onde se cobrem)
  const desenho = useMemo(() => {
    if (fora) {
      const cores: CoresDoMapa = { castelo: COR_HALL, retratos: COR_RETRATOS, ...Object.fromEntries(AREAS.map((a) => [a.onde, a.estandarte])) };
      const doCastelo: LugarDoMapa[] = ['retratos', 'fundo', 'escada', 'oeste', 'leste', 'castelo'];
      const alvos: Alvo[] = [
        { id: 'jardins', nome: t('castelo.mapa.jardins'), cena: 'patio', caixas: LUGARES_DO_MAPA.jardins.caixas, rotulo: LUGARES_DO_MAPA.jardins.rotulo },
        ...CONSTRUCOES.filter((k) => k.id in LUGARES_DO_MAPA).map((k): Alvo => {
          const l = LUGARES_DO_MAPA[k.id as LugarDoMapa];
          return { id: k.id, nome: nomeConstrucao(k.id), cena: cenaDoApp(k.apps[0] ?? ''), caixas: l.caixas, rotulo: l.rotulo };
        }),
        { id: 'castelo', nome: t('castelo.mapa.castelo'), cena: 'castelo', caixas: doCastelo.flatMap((l) => LUGARES_DO_MAPA[l].caixas), rotulo: LUGARES_DO_MAPA.castelo.rotulo },
      ];
      return { arte: desenharMapa(cores), w: MAPA_W, h: MAPA_H, meio: LUGARES_DO_MAPA.castelo.rotulo[0], alvos };
    }
    const planta = montarPlanta(dadosDaPlanta());
    const alvos: Alvo[] = planta.pecas.map((p): Alvo => {
      const [tipo, id] = p.id.split(':') as [string, string | undefined];
      const area = tipo === 'area' ? AREAS.find((a) => a.id === id) : undefined;
      const nome = tipo === 'hall' ? t('castelo.cena.castelo') : tipo === 'retratos' ? t('castelo.cena.retratos') : area ? nomeArea(area) : estadoDoApp(id ?? '') === 'aberta' ? nomeApp(id ?? '') : t('castelo.porta_obras.nome');
      const cena = tipo === 'hall' ? 'castelo' : tipo === 'retratos' ? 'castelo-retratos' : area ? cenaDaAreaAberta(area) : cenaDoApp(id ?? '');
      return { id: p.id, nome, cena, caixas: [p.caixa], ...(p.rotulo ? { rotulo: p.rotulo } : {}) };
    });
    const g = planta.geo.hall;
    return { arte: desenharPlanta(planta), w: planta.w, h: planta.h, meio: (g.x0 + g.x1) / 2, alvos };
  }, [fora]);

  const caixa = useRef<HTMLDivElement>(null);
  const tela = useRef<HTMLCanvasElement>(null);
  const k = useAmpliacao(caixa, desenho.w, desenho.meio);
  const [foco, setFoco] = useState<string | null>(null);
  useEffect(() => {
    const c = tela.current?.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, desenho.w, desenho.h);
    c.drawImage(desenho.arte.tela(), 0, 0);
  }, [desenho]);

  const classe = (base: string, d: Alvo) => `${base}${d.cena ? '' : ' fechado'}${foco === d.id ? ' ativo' : ''}`;
  const ao = (d: Alvo) => ({
    onClick: () => d.cena && ir(d.cena),
    onPointerEnter: () => setFoco(d.id),
    onPointerLeave: () => setFoco(null),
  });
  return (
    <section class="mapa-pergaminho painel" role="dialog" aria-labelledby="mapa-titulo">
      <h2 id="mapa-titulo">{t(fora ? 'castelo.mapa.terrenos.nome' : 'castelo.mapa.nome')}</h2>
      <div class="mapa-moldura" ref={caixa}>
        <div class="mapa-quadro" role="group" aria-label={t(fora ? 'castelo.mapa.terrenos.desenho' : 'castelo.mapa.desenho')} style={{ width: `${desenho.w * k}px`, height: `${desenho.h * k}px` }}>
          <canvas ref={tela} width={desenho.w} height={desenho.h} class="mapa-arte" aria-hidden="true" />
          <svg class="mapa-alvos" viewBox={`0 0 ${desenho.w} ${desenho.h}`} aria-hidden="true">
            {desenho.alvos.map((d) =>
              d.caixas.map(([x, y, w, hh], i) => (
                <rect key={`${d.id}-${i}`} x={x} y={y} width={w} height={hh} rx={3} class={classe('', d).trim()} {...ao(d)}>
                  <title>{d.cena ? d.nome : `${d.nome} · ${t('castelo.estado.obras')}`}</title>
                </rect>
              )),
            )}
          </svg>
          {desenho.alvos
            .filter((d) => d.rotulo)
            .map((d) => {
              const [x, y] = d.rotulo!;
              return (
                <button
                  key={d.id}
                  type="button"
                  class={classe('mapa-rotulo', d)}
                  style={{ left: `${(x / desenho.w) * 100}%`, top: `${(y / desenho.h) * 100}%` }}
                  aria-disabled={d.cena ? undefined : 'true'}
                  aria-label={d.cena ? undefined : `${d.nome} · ${t('castelo.estado.obras')}`}
                  title={d.cena ? undefined : t('castelo.estado.obras')}
                  onFocus={() => setFoco(d.id)}
                  onBlur={() => setFoco(null)}
                  {...ao(d)}
                >
                  {linhas(d.nome).map((l, i) => (
                    <span key={i}>{l}</span>
                  ))}
                </button>
              );
            })}
        </div>
      </div>

      <div class="mapa-listas">
        {fora ? (
          <section>
            <h3>{t('castelo.mapa.fora')}</h3>
            <ul>
              <Linha
                nome={t('castelo.mapa.castelo')}
                detalhe={[t('castelo.cena.castelo'), ...AREAS.map(nomeArea), t('castelo.cena.retratos')].join(' · ')}
                cor={COR_HALL}
                cena="castelo"
                ir={ir}
                t={t}
              />
              <Linha nome={t('castelo.mapa.jardins')} cor="#5d9136" cena="patio" ir={ir} t={t} />
              {CONSTRUCOES.map((k) => (
                <li key={k.id}>
                  <span class="faixa" style={{ background: corDoApp(k.apps[0] ?? '') }} aria-hidden="true" />
                  <div>
                    <strong>{nomeConstrucao(k.id)}</strong>
                    <small>{t(`castelo.estado.${k.estado}`)}</small>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <section>
            <h3>{t('castelo.mapa.dentro')}</h3>
            <ul>
              <Linha nome={t('castelo.cena.castelo')} cor={COR_HALL} cena="castelo" ir={ir} t={t} />
              {AREAS.map((a) => (
                <li key={a.id}>
                  <span class="faixa" style={{ background: a.estandarte }} aria-hidden="true" />
                  <div>
                    <strong>{nomeArea(a)}</strong>
                    <small>{a.estado === 'aberta' ? abertosDa(a).map(nomeApp).join(' · ') : t('castelo.estado.obras')}</small>
                    <div class="acoes">
                      {cenaDaAreaAberta(a) && (
                        <button type="button" class="botao pequeno" onClick={() => ir(cenaDaArea(a.id))}>
                          {t('castelo.mapa.ir')}
                        </button>
                      )}
                      {a.apps.map((app) => {
                        const cena = cenaDoApp(app);
                        return cena ? (
                          <button key={app} type="button" class="botao pequeno principal" onClick={() => ir(cena)}>
                            {nomeApp(app)}
                          </button>
                        ) : null;
                      })}
                    </div>
                  </div>
                </li>
              ))}
              <Linha nome={t('castelo.cena.retratos')} cor={COR_RETRATOS} cena="castelo-retratos" ir={ir} t={t} />
            </ul>
          </section>
        )}
      </div>
      <button type="button" class="botao" onClick={fechar}>
        {t('castelo.fechar')}
      </button>
    </section>
  );
}

function Linha({ nome, detalhe, cor, cena, ir, t }: { nome: string; detalhe?: string; cor: string; cena: string; ir: (c: string) => void; t: T }) {
  return (
    <li>
      <span class="faixa" style={{ background: cor }} aria-hidden="true" />
      <div>
        <strong>{nome}</strong>
        {detalhe && <small>{detalhe}</small>}
        <div class="acoes">
          <button type="button" class="botao pequeno" onClick={() => ir(cena)}>
            {t('castelo.mapa.ir')}
          </button>
        </div>
      </div>
    </li>
  );
}
