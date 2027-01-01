// SPDX-License-Identifier: MPL-2.0

import { CoreError, cellAt, cellCenter, cellKey, spacing, type Cell, type Point } from '@ekfrase/maker-core';
import { chaveNoEndereco, enderecoDaEntrega, entregar, identificar, podeAbrir, receber } from '@ekfrase/arquivo';
import { aoMudarEndereco, avisarMudanca, capturarLinks, ligarAppNoCelular, linksDoApp, migrarHashAntigo, noApp, telaNoApp } from '@ekfrase/interface';
import { DocError, type Command } from '@ekfrase/maker-doc';
import { BIOMES, GenError, type BiomeId } from '@ekfrase/maker-gen';
import { CAMADAS_DO_ALVO, comandosDaBorracha, comandosDoPincel, type Alvo } from './borracha';
import { BRUSHES, brushAvailable, layersOf, miniaturaDoBioma, type Brush, type BrushGroup } from './brushes';
import {
  abrirCompartilhar,
  abrirMeusMundos,
  abrirRede,
  guardarConviteDoEndereco,
  guardarAntesDeTrocar,
  guardarJa,
  iniciarCasca,
  iniciarIdiomaETema,
  mudou,
  mundoDoArquivo,
  mundoNovo,
  salvarNaNuvem,
  temNuvem,
  temPendencia,
  tr,
  type CursorDeOutro,
  type PresencaDoMapa,
} from './casca';
import { DocumentSession, geradorNovo, randomSeed, SoLeitura } from './document';
import { porIcones } from './icones';
import { noLugar } from './lugar';
import { TerrainView } from './terrain';
import { TileLayer } from './tiles';
import { EditIndex, type TileStyle } from '@ekfrase/maker-render';
import {
  BIOME_KEYS,
  CORE_ERROR_KEYS,
  DOC_ERROR_KEYS,
  GEN_ERROR_KEYS,
  formatDistance,
  formatNumber,
  getLocale,
  onLocaleChange,
  t,
  translateDom,
} from './i18n';
import { Renderer, readTheme, type LabelBox, type PlaceLabel, type StrokePreview, type Theme } from './render';
import {
  activeLevel,
  clampScale,
  lerpCamera,
  panBy,
  scaleForLevel,
  screenToWorld,
  worldToScreen,
  zoomAt,
  type Camera,
} from './view';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const stage = $('stage');
const canvas = $<HTMLCanvasElement>('map');
const optGrid = $<HTMLInputElement>('opt-grid');
const optNames = $<HTMLInputElement>('opt-names');
const toast = $('toast');
const docName = $<HTMLInputElement>('doc-name');
const docFile = $<HTMLInputElement>('doc-file');
const worldSeed = $<HTMLInputElement>('world-seed');
const worldNs = $<HTMLInputElement>('world-ns');
const worldEw = $<HTMLInputElement>('world-ew');

const terrain = new TerrainView();
/** Visão do terreno: Mapa (ilustrado) ou Satélite (como um globo virtual). Só apresentação. */
let mapStyle: TileStyle = 'satellite';
/** Mapa em pixel art, desenhado em ladrilhos por Web Workers. */
const tileLayer = new TileLayer(() => requestDraw());

/** Limite do centro da câmera, para as coordenadas do nível 0 ficarem longe do limite de int32. */
const WORLD_LIMIT_M = 1e9;

let session: DocumentSession;

// ---------- preferências (só conveniência local; nada disso é dado do mapa) ----------

const PREFS_KEY = 'ekfrase.viewer.prefs';

interface Prefs {
  locale?: string;
  grid?: boolean;
  names?: boolean;
  style?: TileStyle;
}

function loadPrefs(): Prefs {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Prefs;
  } catch {
    return {};
  }
}

function savePrefs(): void {
  const prefs: Prefs = {
    locale: getLocale(),
    grid: optGrid.checked,
    names: optNames.checked,
    style: mapStyle,
  };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Sem armazenamento (janela privada etc.): segue sem lembrar.
  }
}

// ---------- estado ----------

let width = 1;
let height = 1;
let camera: Camera = { cx: 0, cy: 0, scale: scaleForLevel(0), rotation: 0 };
/** Onde o mouse está no mapa (o alcance do pincel segue o zoom). */
let mouse: Point | null = null;
let theme: Theme;
const renderer = new Renderer(canvas);

let animation: { from: Camera; to: Camera; start: number; duration: number } | null = null;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function clampCamera(c: Camera): Camera {
  const lim = (v: number): number => Math.min(WORLD_LIMIT_M, Math.max(-WORLD_LIMIT_M, v));
  return { ...c, cx: lim(c.cx), cy: lim(c.cy), scale: clampScale(c.scale) };
}

function setCamera(c: Camera): void {
  animation = null;
  camera = clampCamera(c);
  requestDraw();
}

function animateTo(target: Camera, duration = 450): void {
  const to = clampCamera(target);
  if (reducedMotion.matches) {
    setCamera(to);
    return;
  }
  animation = { from: camera, to, start: performance.now(), duration };
  requestDraw();
}

// ---------- desenho ----------

let frame = 0;

function requestDraw(): void {
  if (!frame) frame = requestAnimationFrame(drawFrame);
}

function drawFrame(now: number): void {
  frame = 0;
  let again = false;
  if (animation) {
    const k = Math.min(1, (now - animation.start) / animation.duration);
    camera = lerpCamera(animation.from, animation.to, k);
    if (k >= 1) animation = null;
    else again = true;
  }

  const level = activeLevel(camera.scale);
  const tiles = terrain.available ? tileLayer : null;
  tileLayer.setStyle(mapStyle);
  const stats = renderer.draw(
    {
      camera,
      width,
      height,
      level,
      hover: pincelSobOMouse(nivelDoPincel()),
      tiles,
      grid: optGrid.checked,
      pin: lugar,
      stroke: strokePreview,
      labels: optNames.checked || tool === 'label' ? labels : [],
      selectedLabel,
      cursors: cursores,
    },
    theme,
  );
  labelBoxes = stats.labelBoxes;
  updateHud(level);
  // A prévia da pincelada some quando os ladrilhos redesenhados chegam.
  if (strokePreview && !stroke && (!tiles || !tileLayer.stale)) {
    strokePreview = null;
    requestDraw();
  }
  $('loading').hidden = !(tiles && tileLayer.pending);
  if (again) requestDraw();
}

let lastHud = '';

function updateHud(level: number): void {
  const key = `${level}|${camera.scale}|${getLocale()}`;
  if (key === lastHud) return;
  lastHud = key;
  renderDicaDoPincel(nivelDoPincel());

  // Barra de escala com um valor "redondo" (1, 2 ou 5 × 10^n) de até ~140 px.
  const maxMetres = 140 / camera.scale;
  const pow = 10 ** Math.floor(Math.log10(maxMetres));
  const nice = [5, 2, 1].map((m) => m * pow).find((v) => v <= maxMetres) ?? pow;
  $('scale-bar').style.width = `${nice * camera.scale}px`;
  $('scale-label').textContent = formatDistance(nice);
}

// ---------- avisos ----------

let toastTimer = 0;

function showToast(text: string): void {
  toast.textContent = text;
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.hidden = true), 3200);
}

function showError(e: unknown): void {
  if (e instanceof CoreError) showToast(t(CORE_ERROR_KEYS[e.code]));
  else if (e instanceof DocError) showToast(t(DOC_ERROR_KEYS[e.code]));
  else if (e instanceof GenError) showToast(t(GEN_ERROR_KEYS[e.code]));
  else if (e instanceof SoLeitura) showToast(t('share.readOnly'));
  else throw e;
}

function runCommand(f: () => unknown): void {
  try {
    f();
  } catch (e) {
    showError(e);
  }
}

// ---------- o que há aqui (um clique com a mão) ----------

let lugar: Point | null = null;
/** As camadas pintadas em busca por ponto; refeitas só quando alguém pergunta depois de uma mudança. */
let indice: EditIndex | null = null;

function abrirLugar(p: Point | null): void {
  lugar = p;
  renderLugar();
  requestDraw();
}

function renderLugar(): void {
  const caixa = $('lugar');
  const world = session.store.world();
  let ver: ReturnType<typeof noLugar> | null = null;
  if (lugar) {
    // mais fino que o pincel: o terreno do próprio ponto, não a média da região
    const level = Math.max(0, activeLevel(camera.scale) - 4);
    try {
      const s = terrain.sample(cellAt(level, lugar));
      if (s) {
        if (!indice) {
          const l = paintedLayers();
          indice = new EditIndex(l.paint, l.relief, world.s0M);
        }
        ver = noLugar(s, indice, lugar, level);
      }
    } catch {
      // fora do alcance das coordenadas
    }
  }
  if (!ver) lugar = null;
  caixa.hidden = !ver;
  if (!ver) return;
  const mar = ver.biome === 'ocean';
  $('lugar-bioma').textContent = t(BIOME_KEYS[ver.biome]);
  $('lugar-altura-nome').textContent = t(mar ? 'terrain.depth' : 'terrain.elevation');
  $('lugar-altura').textContent = formatNumber(Math.abs(ver.elevationM), { style: 'unit', unit: 'meter', maximumFractionDigits: 0 });
  $('lugar-temperatura').textContent = formatNumber(ver.temperatureC, { style: 'unit', unit: 'celsius', maximumFractionDigits: 0 });
  $('lugar-umidade').textContent = formatNumber(ver.moisture, { style: 'percent', maximumFractionDigits: 0 });
  // no mar, a umidade do chão não diz nada
  $('lugar-umidade').hidden = mar;
  $('lugar-umidade-nome').hidden = mar;
  $('lugar-pintado').hidden = !ver.pintado;
}

function setupLugar(): void {
  $('lugar-fechar').addEventListener('click', () => abrirLugar(null));
  $('lugar-nomear').addEventListener('click', () => {
    const p = lugar;
    if (!p) return;
    abrirLugar(null);
    openLabelForm(worldToScreen(camera, width, height, p), p);
  });
}

// ---------- mundo e terreno gerado ----------

function renderWorld(): void {
  const w = session.store.world();
  if (document.activeElement !== worldSeed) worldSeed.value = w.seed;
  if (document.activeElement !== worldNs) worldNs.value = String(w.extentKm.ns);
  if (document.activeElement !== worldEw) worldEw.value = String(w.extentKm.ew);
  // só o que a pessoa precisa resolver: o mundo sem gerador (de versão antiga) ou de um gerador que falta aqui
  const none = w.generator.id === 'org.ekfrase.generator.none';
  const aviso = $('world-generator');
  aviso.textContent = none ? t('world.noGenerator') : terrain.error ? t(GEN_ERROR_KEYS[terrain.error.code]) : '';
  aviso.hidden = !aviso.textContent;
  $('world-use-basic').hidden = !none;
}

/** Atualiza o amostrador quando semente, extensão ou gerador mudam. */
function syncTerrain(): void {
  const world = session.store.world();
  if (terrain.update(world)) requestDraw();
  tileLayer.setWorld(terrain.available ? world : null);
  const layers = paintedLayers();
  tileLayer.setEdits(layers.paint, layers.relief);
  indice = null;
}

/** Enquadra a extensão do mundo inteira, de norte para cima. */
function fitWorld(animate = true): void {
  const w = session.store.world();
  const scale = Math.min(width / (w.extentKm.ew * 1000), height / (w.extentKm.ns * 1000)) * 0.92;
  const target = { cx: 0, cy: 0, scale, rotation: 0 };
  if (animate) animateTo(target, 600);
  else setCamera(target);
}

/** Muda a semente ou o tamanho do mundo aberto (o que foi desenhado fica onde está; Desfazer volta). */
function applyWorld(seed: string, vazio?: boolean): void {
  const ns = Number(worldNs.value);
  const ew = Number(worldEw.value);
  const before = session.store.world().extentKm;
  if (!(ns >= 1 && ns <= 20000 && ew >= 1 && ew <= 20000)) {
    showToast(t('error.gen.invalid-world'));
    worldNs.value = String(before.ns);
    worldEw.value = String(before.ew);
    return;
  }
  runCommand(() => session.apply({ type: 'world.update', patch: { seed, extentKm: { ns, ew }, ...(vazio === undefined ? {} : { generator: geradorNovo(vazio) }) } }));
  if (before.ns !== ns || before.ew !== ew) fitWorld();
}

/**
 * "Sortear outro mundo" (e o globo do castelo) e "Começar só com o oceano" (`vazio`). Um mundo com algo feito (pintura, nomes, nome próprio) não
 * é trocado: o atual fica salvo em Meus mundos e abre um documento novo, com outra semente (FB-0001).
 * Um mundo ainda intocado só troca de semente.
 */
async function gerarNovoMundo(vazio = false): Promise<void> {
  const meta = session.store.getMeta();
  const temAlgo = session.store.editCount() > 0 || labels.length > 0 || meta.name !== t('doc.untitled');
  if (!temAlgo) {
    const seed = randomSeed();
    worldSeed.value = seed;
    applyWorld(seed, vazio);
    if (vazio) comecarPelaTerra();
    return;
  }
  if (!(await guardarAntesDeTrocar())) return;
  await mundoNovo(vazio);
  abrirLugar(null);
  fitWorld();
  if (vazio) comecarPelaTerra();
  else showToast(t('world.newKept'));
}

/** O mundo só tem mar: a ferramenta Terreno já na mão, com a planície, e o que fazer. */
function comecarPelaTerra(): void {
  chosen.biome = BRUSHES.find((b) => b.id === 'biome:plain')!;
  setTool('biome');
  showToast(t('world.emptyStart'));
}

function setupWorld(): void {
  $('world-apply').addEventListener('click', () => void gerarNovoMundo());
  $('world-empty').addEventListener('click', () => void gerarNovoMundo(true));
  // vale ao sair do campo ou com Enter
  worldSeed.addEventListener('change', () => {
    const atual = session.store.world().seed;
    if (!worldSeed.value.trim()) worldSeed.value = atual;
    else if (worldSeed.value !== atual) applyWorld(worldSeed.value);
  });
  for (const campo of [worldNs, worldEw]) campo.addEventListener('change', () => applyWorld(session.store.world().seed));
  $('world-fit').addEventListener('click', () => fitWorld());
  $('world-use-basic').addEventListener('click', () =>
    runCommand(() =>
      session.apply({
        type: 'world.update',
        patch: { generator: geradorNovo(false) },
      }),
    ),
  );
}

function buildBiomeLegend(): void {
  const list = $('biome-legend');
  list.replaceChildren();
  for (const b of BIOMES) {
    const li = document.createElement('li');
    const sw = document.createElement('img');
    sw.src = miniaturaDoBioma(b);
    sw.alt = '';
    const label = document.createElement('span');
    label.textContent = t(BIOME_KEYS[b]);
    li.append(sw, label);
    list.append(li);
  }
}

/** Os atalhos da seção "Como usar": a tecla e o que ela faz. */
function buildTeclas(): void {
  const linhas: readonly (readonly [string, string])[] = [
    [t('help.key.wheel'), t('help.wheel')],
    [t('help.key.drag'), t('help.drag')],
    [t('help.key.space'), t('help.space')],
    ['V', t('help.v')],
    ['B', t('help.b')],
    ['N', t('help.n')],
    ['X', t('help.x')],
    ['F', t('help.f')],
    ['Ctrl+Z', t('help.undo')],
    ['Ctrl+Y', t('help.redo')],
  ];
  const lista = $('teclas');
  lista.replaceChildren();
  for (const [tecla, oque] of linhas) {
    const dt = document.createElement('dt');
    dt.textContent = tecla;
    const dd = document.createElement('dd');
    dd.textContent = oque;
    lista.append(dt, dd);
  }
}

// ---------- idioma ----------

function applyLocale(): void {
  document.documentElement.lang = getLocale();
  document.title = t('app.documentTitle');
  translateDom(document);
  lastHud = '';
  renderDocument();
  renderWorld();
  buildBiomeLegend();
  buildTeclas();
  renderTools();
  renderLugar();
  requestDraw();
}

// ---------- documento ----------

function renderDocument(): void {
  const store = session.store;
  if (document.activeElement !== docName) docName.value = store.getMeta().name;
  const status = $('doc-status');
  status.textContent = t(session.dirty ? 'doc.unsaved' : 'doc.saved');
  status.classList.toggle('unsaved', session.dirty);
  $<HTMLButtonElement>('doc-undo').disabled = !store.canUndo();
  $<HTMLButtonElement>('doc-redo').disabled = !store.canRedo();
}

function confirmDiscard(): boolean {
  return !session.dirty || window.confirm(t('doc.confirmDiscard'));
}

/** Miniatura PNG da vista atual para o `preview.png` do arquivo. */
function makePreview(): Promise<Uint8Array | undefined> {
  const w = 320;
  const h = Math.max(1, Math.round((w * canvas.height) / Math.max(1, canvas.width)));
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  small.getContext('2d')?.drawImage(canvas, 0, 0, w, h);
  return new Promise((resolve) => {
    small.toBlob(async (blob) => resolve(blob ? new Uint8Array(await blob.arrayBuffer()) : undefined), 'image/png');
  });
}

async function saveDocument(): Promise<void> {
  try {
    // com a nuvem, exportar não marca como salvo: a nuvem ainda precisa receber as mudanças
    const file = session.save(await makePreview(), !temNuvem());
    showToast(t('doc.savedAs', { file }));
  } catch (e) {
    showError(e);
  }
}

function undo(): void {
  if (!readOnly) session.store.undo();
}

function redo(): void {
  if (!readOnly) session.store.redo();
}

// ---------- X6b: o leitor e os cursores dos outros ----------

/** O mundo aberto é só para ler (o leitor, ou quem foi tirado): as ferramentas somem e nada muda. */
let readOnly = false;

function setReadOnly(on: boolean): void {
  readOnly = on;
  session.readOnly = on;
  document.querySelector('.app')?.classList.toggle('so-leitura', on);
  for (const id of ['doc-name', 'world-seed', 'world-ns', 'world-ew']) {
    const el = document.getElementById(id);
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) el.disabled = on;
  }
  if (on) {
    hideLabelForm();
    setTool('move');
  }
}

let presencaDoMapa: PresencaDoMapa | null = null;
let pararPresenca: () => void = () => undefined;
let cursores: readonly CursorDeOutro[] = [];
let cursorPendente: Point | null | undefined;
let tempoCursor = 0;
let ultimoCursor = 0;
/** De quanto em quanto tempo o cursor vai aos outros (ms). */
const CURSOR_MS = 200;

function usarPresenca(p: PresencaDoMapa | null): void {
  pararPresenca();
  presencaDoMapa = p;
  cursores = [];
  pararPresenca = p
    ? p.aoMudar(() => {
        cursores = p.outros();
        // quantos cursores estão no mapa (o roteiro `conferir/dois-aparelhos.ts` olha; o desenho é no canvas)
        canvas.dataset['cursores'] = String(cursores.length);
        // e os nomes (a nota do RA-4/B1: o da lista assinada na nuvem), separados por "|"
        canvas.dataset['cursoresNomes'] = cursores.map((c) => c.nome).join('|');
        requestDraw();
      })
    : () => undefined;
  requestDraw();
}

/** O mouse andou no mapa (ou saiu dele, `null`): o ponto do mundo vai aos outros no máximo a cada 200 ms. */
function enviarCursor(p: Point | null): void {
  if (!presencaDoMapa) return;
  cursorPendente = p ? screenToWorld(camera, width, height, p) : null;
  if (tempoCursor) return;
  const espera = Math.max(0, CURSOR_MS - (performance.now() - ultimoCursor));
  tempoCursor = window.setTimeout(() => {
    tempoCursor = 0;
    ultimoCursor = performance.now();
    if (cursorPendente !== undefined) presencaDoMapa?.definir(cursorPendente);
    cursorPendente = undefined;
  }, espera);
}

/**
 * Abre um arquivo do aparelho ou entregue por outro app (`/maker/app/abrir/<chave>`). Antes, o envelope do
 * `.ekfr` diz de que app ele é (docs/formato-ekfr.md): se é de outro app da família, oferece abrir lá.
 */
async function abrirArquivo(bytes: Uint8Array, nome: string): Promise<void> {
  const id = identificar(bytes);
  if (id.ok) {
    const v = podeAbrir('maker', id.envelope);
    if (!v.abre && v.motivo === 'outro-app') {
      const app = tr.t(`nucleo.app.${v.app.id}`);
      if (confirm(t('file.otherApp', { app }))) location.href = enderecoDaEntrega(v.app.endereco, await entregar(bytes, nome));
      return;
    }
    if (!v.abre && v.motivo === 'app-desconhecido') {
      showToast(t('file.unknownApp', { app: id.envelope.app }));
      return;
    }
  }
  // o mundo aberto vai para a nuvem antes de dar lugar ao do arquivo
  if (!(await guardarAntesDeTrocar())) return;
  try {
    // o "Aberto: …" sai da casca (no núcleo, o arquivo vira um mundo novo da lista)
    await mundoDoArquivo(bytes);
    abrirLugar(null);
    fitWorld();
  } catch (e) {
    showError(e);
  }
}

function setupDocument(): void {
  session = new DocumentSession(t('doc.untitled'));
  session.onChange(() => {
    // toda mudança vai para o rascunho e, depois, para a nuvem (FB-0001)
    if (session.dirty) mudou();
    refreshLabels();
    syncTerrain();
    renderDocument();
    renderWorld();
    renderLugar();
    requestDraw();
  });
  syncTerrain();

  docName.addEventListener('change', () => {
    const name = docName.value.trim() || t('doc.untitled');
    if (name !== session.store.getMeta().name) runCommand(() => session.apply({ type: 'meta.rename', name }));
    docName.value = session.store.getMeta().name;
  });
  $('doc-new').addEventListener('click', async () => {
    if (!(await guardarAntesDeTrocar())) return;
    // o mundo novo já é "o da última vez": vai para a nuvem e é ele que abre ao recarregar
    await mundoNovo();
    abrirLugar(null);
    fitWorld();
  });
  // Abrir e Salvar são da nuvem (a conta Ekfrase); Importar e Exportar, do arquivo .ekfr
  $('doc-open').addEventListener('click', abrirMeusMundos);
  // X6: por onde o mundo anda entre os aparelhos (o botão aparece quando o Maker está no núcleo)
  $('doc-rede').addEventListener('click', abrirRede);
  // X6b: os membros do mundo e os convites (o botão aparece quando o Maker está no núcleo)
  $('doc-share').addEventListener('click', abrirCompartilhar);
  // o seletor de arquivo precisa do clique direto (sem esperar a nuvem): o mundo atual é guardado depois
  $('doc-import').addEventListener('click', () => {
    if (temNuvem() || confirmDiscard()) docFile.click();
  });
  docFile.addEventListener('change', async () => {
    const file = docFile.files?.[0];
    docFile.value = '';
    if (!file) return;
    await abrirArquivo(new Uint8Array(await file.arrayBuffer()), file.name);
  });
  $('doc-save').addEventListener('click', () => void salvarNaNuvem());
  $('doc-export').addEventListener('click', () => void saveDocument());
  $('doc-undo').addEventListener('click', undo);
  $('doc-redo').addEventListener('click', redo);

  // Atalhos: Ctrl+Z desfaz, Ctrl+Y ou Ctrl+Shift+Z refaz, Ctrl+S salva na nuvem, Ctrl+O abre Meus mundos.
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    const typing = e.target instanceof HTMLInputElement && e.target.type === 'text';
    if ((key === 'z' || key === 'y') && typing) return; // o campo de texto tem o próprio desfazer
    if (key === 'z' && !e.shiftKey) undo();
    else if (key === 'y' || (key === 'z' && e.shiftKey)) redo();
    else if (key === 's') void salvarNaNuvem();
    else if (key === 'o') abrirMeusMundos();
    else return;
    e.preventDefault();
  });

  // Algo ainda não chegou à nuvem: o navegador pergunta antes de fechar ou recarregar a página
  // (o rascunho deste navegador já guardou tudo). Ao sair da aba, manda para a nuvem já.
  window.addEventListener('beforeunload', (e) => {
    guardarJa();
    if (temPendencia()) e.preventDefault();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') guardarJa();
  });
}

// ---------- ferramentas, pincéis e nomes de lugares ----------

type Tool = 'move' | BrushGroup | 'label' | 'eraser';
const TOOLS: readonly Tool[] = ['move', 'biome', 'relief', 'vegetation', 'building', 'label', 'eraser'];
const OPTIONS_TITLE: Readonly<Record<Exclude<Tool, 'move'>, string>> = {
  biome: 'options.biome',
  relief: 'options.relief',
  vegetation: 'options.vegetation',
  building: 'options.building',
  label: 'options.label',
  eraser: 'options.eraser',
};
let tool: Tool = 'move';
/** A última ferramenta além da mão (a tecla E alterna as duas). */
let lastTool: Tool = 'biome';
const firstOf = (g: BrushGroup): Brush => BRUSHES.find((b) => b.group === g)!;
/** O pincel escolhido em cada ferramenta: trocar de ferramenta e voltar não perde a escolha. */
const chosen: Record<BrushGroup, Brush> = {
  biome: BRUSHES.find((b) => b.id === 'biome:forest')!,
  relief: firstOf('relief'),
  vegetation: firstOf('vegetation'),
  building: firstOf('building'),
};
let lastGroup: BrushGroup = 'biome';
const ERASER: readonly { readonly alvo: Alvo; readonly key: string; readonly img: string }[] = [
  { alvo: 'all', key: 'eraser.all', img: miniaturaDoBioma('plain') },
  { alvo: 'relief', key: 'tool.relief', img: firstOf('relief').img },
  { alvo: 'trees', key: 'tool.vegetation', img: firstOf('vegetation').img },
  { alvo: 'building', key: 'tool.building', img: firstOf('building').img },
  { alvo: 'land', key: 'eraser.land', img: miniaturaDoBioma('ocean') },
  { alvo: 'original', key: 'eraser.original', img: miniaturaDoBioma('forest') },
];
const ERASER_HINT: Readonly<Record<Alvo, string>> = {
  all: 'eraser.hint.all',
  relief: 'eraser.hint.relief',
  trees: 'eraser.hint.trees',
  building: 'eraser.hint.building',
  land: 'eraser.hint.land',
  original: 'eraser.hint.original',
};
/** O que a borracha apaga. */
let alvo: Alvo = 'all';
let optionsOpen = true;
/** Pincelada em andamento: células tocadas e as já gravadas (a gravação acontece aos poucos). */
let stroke: {
  readonly cells: Map<string, Cell>;
  readonly flushed: Set<string>;
  readonly level: number;
  last: Point | null;
  readonly pointer: number;
  lastFlush: number;
  erased: number;
} | null = null;
/** Prévia que fica na tela até os ladrilhos redesenhados chegarem. */
let strokePreview: StrokePreview | null = null;
let spaceHeld = false;
/** Intervalo entre gravações durante a pincelada: as árvores vão surgindo enquanto se arrasta. */
const FLUSH_MS = 120;

const PREVIEW_BIOME: Readonly<Record<BrushGroup, BiomeId>> = {
  biome: 'plain',
  vegetation: 'forest',
  relief: 'tundra',
  building: 'desert',
};

/** O pincel da ferramenta em uso; null na mão, nos nomes e na borracha. */
function currentBrush(): Brush | null {
  return tool === 'move' || tool === 'label' || tool === 'eraser' ? null : chosen[tool];
}

/** O tamanho do toque: quantos níveis mais fino que o do zoom (cada nível é umas 2,6 vezes menor). */
const TAMANHOS = [
  { menos: 2, id: 'tamanho-p' },
  { menos: 1, id: 'tamanho-m' },
  { menos: 0, id: 'tamanho-g' },
] as const;
const TAMANHO_KEY = 'ekfrase.maker.tamanho';
let menos = Number(localStorage.getItem(TAMANHO_KEY) ?? 1);
if (!TAMANHOS.some((x) => x.menos === menos)) menos = 1;

/** O nível das células que o pincel e a borracha tocam neste zoom. */
function nivelDoPincel(): number {
  return Math.max(0, activeLevel(camera.scale) - menos);
}

function painting(): boolean {
  return tool === 'eraser' || currentBrush() !== null;
}

/** O hexágono que a próxima pincelada pinta. */
function pincelSobOMouse(level: number): Cell | null {
  if (!mouse || !painting() || spaceHeld || pointers.size > 0) return null;
  const b = currentBrush();
  if (b && !brushAvailable(b, level)) return null;
  try {
    return cellAt(level, screenToWorld(camera, width, height, mouse));
  } catch {
    return null;
  }
}

function setTool(next: Tool): void {
  if (readOnly && next !== 'move') return;
  endStroke(true);
  if (next !== tool) optionsOpen = true;
  tool = next;
  if (next !== 'move') {
    lastTool = next;
    abrirLugar(null);
  }
  if (next !== 'move' && next !== 'label' && next !== 'eraser') lastGroup = next;
  if (next !== 'label') hideLabelForm();
  renderTools();
  requestDraw();
}

/** Clicar na ferramenta em uso recolhe (ou abre) as opções dela. */
function pressTool(next: Tool): void {
  if (next === tool && next !== 'move') {
    optionsOpen = !optionsOpen;
    renderTools();
  } else setTool(next);
}

function botaoDePincel(nome: string, img: string | null, escolhido: boolean, aoEscolher: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pincel';
  b.setAttribute('aria-pressed', String(escolhido));
  if (img) {
    const i = document.createElement('img');
    i.src = img;
    i.alt = '';
    b.append(i);
  }
  const s = document.createElement('span');
  s.textContent = nome;
  b.append(s);
  b.onclick = () => {
    aoEscolher();
    renderTools();
  };
  return b;
}

/** A fila de ferramentas e as opções da escolhida. */
function renderTools(): void {
  for (const f of TOOLS) $(`tool-${f}`).setAttribute('aria-pressed', String(f === tool));
  $('opcoes').hidden = tool === 'move' || !optionsOpen;
  canvas.classList.toggle('painting', tool !== 'move' && !spaceHeld);
  if (tool === 'move') return;
  $('opcoes-titulo').textContent = t(OPTIONS_TITLE[tool]);
  const caixa = $('pinceis');
  // a escolha com o teclado não perde o foco quando os botões são refeitos
  const foco = [...caixa.children].indexOf(document.activeElement as Element);
  caixa.replaceChildren();
  if (tool === 'eraser') {
    for (const o of ERASER) caixa.append(botaoDePincel(t(o.key), o.img, o.alvo === alvo, () => (alvo = o.alvo)));
  } else if (tool !== 'label') {
    const g = tool;
    for (const b of BRUSHES) if (b.group === g) caixa.append(botaoDePincel(t(b.nameKey), b.img, b === chosen[g], () => (chosen[g] = b)));
  }
  if (foco >= 0) (caixa.children[foco] as HTMLElement | undefined)?.focus();
  for (const x of TAMANHOS) $(x.id).setAttribute('aria-pressed', String(x.menos === menos));
  $('opcoes-tamanho').hidden = tool === 'label';
  renderDicaDoPincel(nivelDoPincel());
}

/** O que o pincel faz neste zoom: o tamanho do toque ou, longe demais, o botão que aproxima. */
function renderDicaDoPincel(level: number): void {
  const dica = $('opcoes-dica');
  const aproximar = $('opcoes-aproximar');
  const b = currentBrush();
  const longe = b !== null && !brushAvailable(b, level);
  aproximar.hidden = !longe;
  for (const el of $('pinceis').children) (el as HTMLButtonElement).disabled = longe;
  const size = formatDistance(spacing(level));
  if (tool === 'label') dica.textContent = t('label.howto');
  else if (tool === 'eraser') dica.textContent = t(ERASER_HINT[alvo], { size });
  else if (longe) dica.textContent = t('brush.tooFar');
  else if (tool === 'relief') dica.textContent = t('brush.reliefSize', { size });
  else dica.textContent = t('brush.size', { size });
}

function setupFerramentas(): void {
  for (const f of TOOLS) {
    $(`tool-${f}`).addEventListener('click', (e) => {
      pressTool(f);
      // com o mouse, o foco volta ao mapa: o Espaço move o mapa e não aperta o botão de novo
      if (e.detail > 0) canvas.focus({ preventScroll: true });
    });
  }
  $('opcoes-fechar').addEventListener('click', () => {
    optionsOpen = false;
    renderTools();
  });
  for (const x of TAMANHOS) {
    $(x.id).addEventListener('click', () => {
      menos = x.menos;
      localStorage.setItem(TAMANHO_KEY, String(menos));
      renderTools();
      requestDraw();
    });
  }
  $('opcoes-aproximar').addEventListener('click', () => {
    const b = currentBrush();
    if (b?.maxLevel !== undefined) animateTo({ ...camera, scale: scaleForLevel(b.maxLevel + menos) }, 900);
  });
}

function startStroke(screen: Point, pointer: number): boolean {
  const level = nivelDoPincel();
  const b = currentBrush();
  if (b && !brushAvailable(b, level)) {
    showToast(t('brush.tooFar'));
    return false;
  }
  session.beginGroup();
  stroke = { cells: new Map(), flushed: new Set(), level, last: null, pointer, lastFlush: performance.now(), erased: 0 };
  addStrokePoint(screen);
  return true;
}

/** Acrescenta à pincelada as células sob o ponteiro, sem deixar buracos entre dois eventos. */
function addStrokePoint(screen: Point): void {
  if (!stroke) return;
  const level = stroke.level;
  const world = screenToWorld(camera, width, height, screen);
  const from = stroke.last ?? world;
  const step = spacing(level) * 0.35;
  const n = Math.max(1, Math.ceil(Math.hypot(world.x - from.x, world.y - from.y) / step));
  for (let i = 0; i <= n; i++) {
    const p = { x: from.x + ((world.x - from.x) * i) / n, y: from.y + ((world.y - from.y) * i) / n };
    try {
      const c = cellAt(level, p);
      stroke.cells.set(cellKey(c), c);
    } catch {
      // fora do alcance das coordenadas: ignora
    }
  }
  stroke.last = world;
  const b = currentBrush();
  strokePreview = {
    cells: [...stroke.cells.values()],
    biome: !b ? null : b.layer === 'biome' ? (b.value as BiomeId) : PREVIEW_BIOME[b.group],
  };
  if (performance.now() - stroke.lastFlush > FLUSH_MS) flushStroke();
  requestDraw();
}

/** Grava as células novas da pincelada (dentro do grupo: tudo vira um só passo de desfazer). */
function flushStroke(): void {
  if (!stroke) return;
  const store = session.store;
  const novas: Cell[] = [];
  for (const [key, c] of stroke.cells) {
    if (stroke.flushed.has(key)) continue;
    stroke.flushed.add(key);
    novas.push(c);
  }
  if (novas.length === 0) return;
  const b = currentBrush();
  const commands = b ? comandosDoPincel(store, novas, stroke.level, b.layer, b.value) : comandosDaBorracha(store, novas, stroke.level, alvo);
  if (!b) stroke.erased += commands.length;
  stroke.lastFlush = performance.now();
  if (commands.length) runCommand(() => session.applyAll(commands));
}

/** "Mapa original" não achou nada para tirar, mas a pintura que se vê ali foi feita de mais longe? */
function pintadaDeMaisLonge(cells: Iterable<Cell>): boolean {
  for (const c of cells) for (const prop of CAMADAS_DO_ALVO[alvo]) if (session.store.effectiveEdit(c, prop)) return true;
  return false;
}

function endStroke(commit: boolean): void {
  if (!stroke) return;
  if (commit) flushStroke();
  const fim = stroke;
  stroke = null;
  session.endGroup();
  if (!commit) strokePreview = null;
  else if (tool === 'eraser' && fim.erased === 0) {
    strokePreview = null;
    if (alvo === 'original' && pintadaDeMaisLonge(fim.cells.values())) showToast(t('eraser.farther'));
  } else if ((tool === 'vegetation' || tool === 'building') && soMar(fim.cells.values())) showToast(t('brush.onSea'));
  requestDraw();
}

/** Mata e casas só aparecem em terra: a pincelada inteira caiu no mar? */
function soMar(cells: Iterable<Cell>): boolean {
  const l = paintedLayers();
  const edits = new EditIndex(l.paint, l.relief, session.store.world().s0M);
  for (const c of cells) {
    const s = terrain.sample(c);
    if (!s || noLugar(s, edits, cellCenter(c, session.store.world().s0M), c.level).biome !== 'ocean') return false;
  }
  return true;
}

/** Camadas pintadas do documento, para os Workers. */
function paintedLayers(): ReturnType<typeof layersOf> {
  return layersOf((prop) => session.store.editsOf(prop));
}

// ---------- nomes de lugares (entidades "label") ----------

const LABEL_CATEGORIES = ['region', 'sea', 'lake', 'river', 'forest', 'mountain', 'range', 'city', 'building'] as const;
type LabelCategory = (typeof LABEL_CATEGORIES)[number];
const LABEL_KEYS: Readonly<Record<LabelCategory, string>> = {
  region: 'label.category.region',
  sea: 'label.category.sea',
  lake: 'label.category.lake',
  river: 'label.category.river',
  forest: 'label.category.forest',
  mountain: 'label.category.mountain',
  range: 'label.category.range',
  city: 'label.category.city',
  building: 'label.category.building',
};
let labels: PlaceLabel[] = [];
let selectedLabel: string | null = null;
let labelBoxes: readonly LabelBox[] = [];
let pendingLabel: Point | null = null;
let lastCategory: LabelCategory = 'region';

function isCategory(v: unknown): v is LabelCategory {
  return typeof v === 'string' && (LABEL_CATEGORIES as readonly string[]).includes(v);
}

function refreshLabels(): void {
  labels = session.store.entitiesOfType('label').map(({ id, entity }) => ({
    id,
    x: entity.posKm.x * 1000,
    y: entity.posKm.y * 1000,
    name: String(entity.components['name'] ?? ''),
    category: isCategory(entity.components['category']) ? entity.components['category'] : 'region',
    level: Number(entity.components['level'] ?? 0),
  }));
  if (selectedLabel && !labels.some((l) => l.id === selectedLabel)) selectedLabel = null;
}

function fillCategories(select: HTMLSelectElement, value: LabelCategory): void {
  select.replaceChildren();
  for (const c of LABEL_CATEGORIES) {
    const opt = document.createElement('option');
    opt.value = c;
    opt.textContent = t(LABEL_KEYS[c]);
    opt.selected = c === value;
    select.append(opt);
  }
}

/** Nome sendo editado no formulário flutuante (null = criando um novo). */
let editingLabel: string | null = null;

function placeLabelForm(screen: Point): void {
  const form = $('label-form');
  form.hidden = false;
  form.style.left = `${Math.max(8, Math.min(screen.x - form.offsetWidth / 2, width - form.offsetWidth - 8))}px`;
  form.style.top = `${Math.max(8, Math.min(screen.y + 18, height - form.offsetHeight - 8))}px`;
}

function openLabelForm(screen: Point, world: Point): void {
  pendingLabel = world;
  editingLabel = null;
  selectedLabel = null;
  $('label-form-delete').hidden = true;
  $('label-form-cancel').hidden = false;
  placeLabelForm(screen);
  const input = $<HTMLInputElement>('label-new-name');
  input.value = '';
  input.placeholder = t('label.placeholder');
  fillCategories($<HTMLSelectElement>('label-new-category'), lastCategory);
  $('label-submit').textContent = t('label.create');
  input.focus();
}

/** Abre o formulário flutuante já preenchido, junto do nome clicado, para renomear ou mudar o tipo. */
function openLabelEditor(id: string, screen: Point): void {
  const l = labels.find((x) => x.id === id);
  if (!l) return;
  pendingLabel = null;
  editingLabel = id;
  selectedLabel = id;
  $('label-form-delete').hidden = false;
  $('label-form-cancel').hidden = true;
  placeLabelForm(screen);
  const input = $<HTMLInputElement>('label-new-name');
  input.value = l.name;
  fillCategories($<HTMLSelectElement>('label-new-category'), isCategory(l.category) ? l.category : 'region');
  $('label-submit').textContent = t('label.save');
  input.focus();
  input.select();
  requestDraw();
}

function hideLabelForm(): void {
  $('label-form').hidden = true;
  pendingLabel = null;
  editingLabel = null;
  selectedLabel = null;
  requestDraw();
}

function createLabel(): void {
  const name = $<HTMLInputElement>('label-new-name').value.trim();
  const category = $<HTMLSelectElement>('label-new-category').value;
  if (editingLabel) {
    const id = editingLabel;
    const l = labels.find((x) => x.id === id);
    hideLabelForm();
    if (!l || !isCategory(category)) return;
    const commands: Command[] = [];
    if (name && name !== l.name) commands.push({ type: 'entity.setComponent', id, name: 'name', value: name });
    if (category !== l.category) commands.push({ type: 'entity.setComponent', id, name: 'category', value: category });
    if (commands.length) runCommand(() => session.applyAll(commands));
    lastCategory = category;
    return;
  }
  if (!pendingLabel || !name || !isCategory(category)) {
    hideLabelForm();
    return;
  }
  lastCategory = category;
  const at = pendingLabel;
  hideLabelForm();
  runCommand(() => {
    session.apply({
      type: 'entity.add',
      entity: {
        type: 'label',
        posKm: { x: at.x / 1000, y: at.y / 1000 },
        components: { name, category, level: activeLevel(camera.scale) },
      },
    });
  });
}

function setupLabels(): void {
  $('label-form').addEventListener('submit', (e) => {
    e.preventDefault();
    createLabel();
  });
  $('label-form').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideLabelForm();
  });
  $('label-form-delete').addEventListener('click', () => {
    const id = editingLabel;
    hideLabelForm();
    if (id) runCommand(() => session.apply({ type: 'entity.remove', id }));
  });
  $('label-form-cancel').addEventListener('click', hideLabelForm);
}

/** Nome de lugar sob o ponto da tela (o último desenhado fica por cima). */
function labelAt(p: Point): string | null {
  for (let i = labelBoxes.length - 1; i >= 0; i--) {
    const b = labelBoxes[i]!;
    if (p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1) return b.id;
  }
  return null;
}

// ---------- entrada: arrastar, zoom, clique, pincel, teclado ----------

const pointers = new Map<number, Point>();
let dragDistance = 0;
let pinchDistance = 0;

function localPoint(e: MouseEvent): Point {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    // ponteiro sintético (testes): segue sem captura
  }
  const p = localPoint(e);
  if (stroke) {
    // segundo dedo durante a pincelada: encerra a pincelada e vira gesto de zoom
    endStroke(false);
  } else if (painting() && e.button === 0 && !spaceHeld && startStroke(p, e.pointerId)) {
    return;
  }
  hideLabelForm();
  pointers.set(e.pointerId, p);
  dragDistance = 0;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchDistance = Math.hypot(a!.x - b!.x, a!.y - b!.y);
  }
  canvas.classList.add('dragging');
});

canvas.addEventListener('pointermove', (e) => {
  const p = localPoint(e);
  enviarCursor(p);
  // no toque não há ponteiro parado em cima do mapa: o alcance do pincel só aparece com o mouse
  mouse = e.pointerType === 'touch' ? null : p;
  if (stroke && e.pointerId === stroke.pointer) {
    addStrokePoint(p);
  }
  const prev = pointers.get(e.pointerId);
  if (!prev) {
    if (painting()) requestDraw();
    return;
  }
  pointers.set(e.pointerId, p);
  if (pointers.size === 1) {
    dragDistance += Math.hypot(p.x - prev.x, p.y - prev.y);
    setCamera(panBy(camera, p.x - prev.x, p.y - prev.y));
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
    const mid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
    if (pinchDistance > 0) setCamera(zoomAt(camera, width, height, mid, dist / pinchDistance));
    pinchDistance = dist;
    dragDistance = Infinity;
  }
});

function endPointer(e: PointerEvent): void {
  if (stroke && e.pointerId === stroke.pointer) {
    endStroke(e.type === 'pointerup');
    return;
  }
  const wasSingle = pointers.size === 1;
  pointers.delete(e.pointerId);
  if (pointers.size === 0) canvas.classList.remove('dragging');
  if (e.type === 'pointerup' && wasSingle && dragDistance < 5 && e.button === 0) {
    const p = localPoint(e);
    const world = screenToWorld(camera, width, height, p);
    // Clicar num nome (em qualquer ferramenta) abre a edição no próprio mapa.
    const hit = labelAt(p);
    if (hit && !readOnly) openLabelEditor(hit, p);
    else if (tool === 'label') openLabelForm(p, world);
    else if (tool === 'move') abrirLugar(world);
  }
}

canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => {
  enviarCursor(null);
  mouse = null;
  if (painting()) requestDraw();
});

// Atalhos: V mão, B último pincel, X borracha, N nomes, E alterna a mão e a última ferramenta; Espaço segurado move o mapa.
window.addEventListener('keydown', (e) => {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === ' ') {
    if (!spaceHeld) {
      spaceHeld = true;
      soltarOuPegar();
    }
    if (e.target === canvas || e.target === document.body) e.preventDefault();
    return;
  }
  const key = e.key.toLowerCase();
  if (key === 'e') setTool(tool === 'move' ? lastTool : 'move');
  else if (key === 'v') setTool('move');
  else if (key === 'b') setTool(lastGroup);
  else if (key === 'x') setTool('eraser');
  else if (key === 'n') setTool('label');
});

/** Com o Espaço, o pincel vira mão por um instante. */
function soltarOuPegar(): void {
  canvas.classList.toggle('painting', tool !== 'move' && !spaceHeld);
  requestDraw();
}

window.addEventListener('keyup', (e) => {
  if (e.key === ' ' && spaceHeld) {
    spaceHeld = false;
    soltarOuPegar();
  }
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    setCamera(zoomAt(camera, width, height, localPoint(e), Math.exp(-delta * 0.0015)));
  },
  { passive: false },
);

const SQRT7 = Math.sqrt(7);

function zoomStep(factor: number): void {
  const target = animation ? animation.to : camera;
  animateTo(zoomAt(target, width, height, { x: width / 2, y: height / 2 }, factor), 320);
}

canvas.addEventListener('keydown', (e) => {
  const step = 80;
  const actions: Record<string, () => void> = {
    ArrowLeft: () => setCamera(panBy(camera, step, 0)),
    ArrowRight: () => setCamera(panBy(camera, -step, 0)),
    ArrowUp: () => setCamera(panBy(camera, 0, step)),
    ArrowDown: () => setCamera(panBy(camera, 0, -step)),
    '+': () => zoomStep(SQRT7),
    '=': () => zoomStep(SQRT7),
    '-': () => zoomStep(1 / SQRT7),
    Escape: () => (lugar ? abrirLugar(null) : setTool('move')),
  };
  const action = actions[e.key];
  if (action) {
    e.preventDefault();
    action();
  }
});

$('zoom-in').addEventListener('click', () => zoomStep(SQRT7));
$('zoom-out').addEventListener('click', () => zoomStep(1 / SQRT7));

for (const opt of [optGrid, optNames]) {
  opt.addEventListener('change', () => {
    savePrefs();
    requestDraw();
  });
}

// ---------- início ----------

function resize(): void {
  const r = stage.getBoundingClientRect();
  width = Math.max(1, r.width);
  height = Math.max(1, r.height);
  renderer.resize(width, height, window.devicePixelRatio || 1);
  lastHud = '';
  requestDraw();
}

function init(): void {
  // instalar no celular (DEC-P092): antes de tudo, porque aberto pelo ícone na entrada ele vai direto ao app
  ligarAppNoCelular({ app: 'maker', base: import.meta.env.BASE_URL, producao: import.meta.env.PROD, idioma: () => tr.idioma(), aoTrocarIdioma: (f) => tr.aoTrocar(f) });
  // endereços antigos (`/maker/#/novo`) viram os novos; links `/maker/...` trocam de tela sem recarregar
  // X6b: o link do convite (`/maker/app/convite#…`) vai para a sessionStorage e sai do endereço antes de tudo
  guardarConviteDoEndereco();
  migrarHashAntigo('maker');
  capturarLinks(linksDoApp('maker'));
  const prefs = loadPrefs();
  // o idioma e o tema do Ekfrase (os mesmos em todo o site) mandam: src/casca.tsx
  iniciarIdiomaETema();
  optGrid.checked = prefs.grid ?? false;
  optNames.checked = prefs.names ?? true;
  porIcones(document);

  theme = readTheme(document.documentElement);
  const lerTema = (): void => {
    theme = readTheme(document.documentElement);
    lastHud = '';
    requestDraw();
  };
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', lerTema);
  // o botão de tema do topo troca o atributo data-tema da página
  new MutationObserver(lerTema).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });

  setupDocument();
  setupWorld();
  setupLabels();
  setupLugar();
  setupFerramentas();
  mapStyle = prefs.style === 'map' ? 'map' : 'satellite';
  const renderStyle = (): void => {
    $('style-map').setAttribute('aria-pressed', String(mapStyle === 'map'));
    $('style-satellite').setAttribute('aria-pressed', String(mapStyle === 'satellite'));
  };
  const chooseStyle = (s: TileStyle): void => {
    mapStyle = s;
    renderStyle();
    savePrefs();
    requestDraw();
  };
  renderStyle();
  $('style-map').addEventListener('click', () => chooseStyle('map'));
  $('style-satellite').addEventListener('click', () => chooseStyle('satellite'));
  onLocaleChange(applyLocale);
  applyLocale();

  new ResizeObserver(resize).observe(stage);
  resize();

  // Começa mostrando o mundo inteiro.
  fitWorld(false);
  requestDraw();

  // Pedidos que chegam do passeio do castelo (DEC-P040): cada objeto do salão do cartógrafo abre uma parte do
  // Maker. /maker/app/novo (globo), /mapa (quadro), /satelite (luneta), /editar (escrivaninha); e o .ekfr
  // entregue por outro app ou pelo roteador do site: /maker/app/abrir/<chave>.
  const pedido = (): void => {
    const tela = telaNoApp('maker');
    if (!tela || tela.length === 0) return;
    // o endereço é limpo antes de atender: vira `/maker/app`
    const chave = chaveNoEndereco();
    history.replaceState(null, '', noApp('maker') + location.search);
    avisarMudanca();
    if (chave) {
      void receber(chave).then((e) => (e ? abrirArquivo(e.bytes, e.nome) : showToast(t('file.handoffExpired'))));
      return;
    }
    const p = tela[0];
    if (p === 'novo') void gerarNovoMundo();
    else if (p === 'mapa') chooseStyle('map');
    else if (p === 'satelite') chooseStyle('satellite');
    else if (p === 'editar') setTool('biome');
  };

  setupPainelETelaCheia();

  // a casca do Ekfrase: topo, rodapé, a entrada (login) e a nuvem. Os pedidos do endereço esperam o
  // mundo da última vez abrir (senão o "mundo novo" do globo cairia por baixo dele).
  void iniciarCasca({
    nome: () => session.store.getMeta().name,
    bytes: async () => session.bytes(await makePreview()),
    bytesRapido: () => session.bytes(),
    abrir: (bytes, avisar = true) => {
      session.open(bytes);
      if (avisar) showToast(t('doc.opened', { name: session.store.getMeta().name }));
      abrirLugar(null);
      fitWorld(false);
    },
    novo: (vazio) => session.newDocument(t('doc.untitled'), vazio),
    nomeNovo: () => t('doc.untitled'),
    usar: (store, avisar = true) => {
      session.use(store);
      if (avisar) showToast(t('doc.opened', { name: session.store.getMeta().name }));
      abrirLugar(null);
      fitWorld(false);
    },
    marcarSalvo: () => session.markSaved(),
    marcarSujo: () => session.markDirty(),
    sujo: () => session.dirty,
    aviso: showToast,
    erro: showError,
    estadoNuvem: (texto) => {
      $('doc-cloud').textContent = texto;
      $('doc-status').title = texto;
    },
    somenteLeitura: setReadOnly,
    presenca: usarPresenca,
    pronto: () => {
      pedido();
      aoMudarEndereco(pedido);
    },
  });
}

// ---------- o que se recolhe e a tela cheia (FB-0001, DEC-066) ----------

const PAINEL_KEY = 'ekfrase.maker.painel';
const FERRAMENTAS_KEY = 'ekfrase.maker.ferramentas';
const SECOES_KEY = 'ekfrase.maker.secoes';

function lembrar(chave: string, valor: string): void {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    // sem armazenamento
  }
}

function lembrado(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}

/** A fila de ferramentas se recolhe numa aba. */
function setupRecolherFerramentas(): void {
  const caixa = $('ferramentas');
  const botao = $('trilho-recolher');
  const mostrar = (): void => {
    const recolhidas = caixa.classList.contains('recolhidas');
    const texto = t(recolhidas ? 'tools.show' : 'tools.hide');
    botao.title = texto;
    botao.setAttribute('aria-label', texto);
    botao.setAttribute('aria-expanded', String(!recolhidas));
  };
  caixa.classList.toggle('recolhidas', lembrado(FERRAMENTAS_KEY) === 'recolhidas');
  botao.addEventListener('click', () => {
    const r = caixa.classList.toggle('recolhidas');
    lembrar(FERRAMENTAS_KEY, r ? 'recolhidas' : 'abertas');
    // recolhidas, nenhum pincel fica na mão sem a pessoa ver
    if (r) setTool('move');
    mostrar();
  });
  onLocaleChange(mostrar);
  mostrar();
}

/** Cada parte do menu lembra se estava aberta. */
function setupSecoes(): void {
  let salvas: Record<string, boolean> = {};
  try {
    salvas = (JSON.parse(lembrado(SECOES_KEY) ?? '{}') ?? {}) as Record<string, boolean>;
  } catch {
    // guardado estragado: as de fábrica
  }
  for (const d of document.querySelectorAll<HTMLDetailsElement>('details.secao')) {
    const s = salvas[d.id];
    if (typeof s === 'boolean') d.open = s;
    d.addEventListener('toggle', () => {
      salvas[d.id] = d.open;
      lembrar(SECOES_KEY, JSON.stringify(salvas));
    });
  }
}

/**
 * O menu da direita se recolhe (mais espaço para o mapa; lembrado neste aparelho) e a tela cheia esconde topo, menu e
 * rodapé: só o mapa e os controles dele. F liga e desliga a tela cheia; Esc sai. No celular, o menu é uma gaveta por
 * cima do mapa e começa sempre fechado.
 */
function setupPainelETelaCheia(): void {
  setupRecolherFerramentas();
  setupSecoes();
  const app = document.querySelector<HTMLElement>('.app')!;
  const botaoTela = $<HTMLButtonElement>('toggle-fullscreen');
  const estreita = window.matchMedia('(max-width: 820px)');
  const mostrar = (): void => {
    const cheia = app.classList.contains('tela-cheia');
    const texto = t(cheia ? 'view.fullscreenExit' : 'view.fullscreen');
    botaoTela.setAttribute('aria-pressed', String(cheia));
    botaoTela.title = texto;
    botaoTela.setAttribute('aria-label', texto);
    dispatchEvent(new Event('resize'));
  };
  const recolher = (r: boolean): void => {
    app.classList.toggle('painel-recolhido', r);
    if (!estreita.matches) lembrar(PAINEL_KEY, r ? 'recolhido' : 'aberto');
    mostrar();
  };
  app.classList.toggle('painel-recolhido', estreita.matches || lembrado(PAINEL_KEY) === 'recolhido');
  estreita.addEventListener('change', () => app.classList.toggle('painel-recolhido', estreita.matches || lembrado(PAINEL_KEY) === 'recolhido'));
  $('toggle-panel').addEventListener('click', () => {
    recolher(false);
    $('painel-fechar').focus();
  });
  $('painel-fechar').addEventListener('click', () => {
    recolher(true);
    $('toggle-panel').focus();
  });
  const telaCheia = (ligar: boolean): void => {
    app.classList.toggle('tela-cheia', ligar);
    if (ligar && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => undefined);
    if (!ligar && document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
    mostrar();
  };
  botaoTela.addEventListener('click', () => telaCheia(!app.classList.contains('tela-cheia')));
  // o Esc do navegador sai da tela cheia: o editor acompanha
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && app.classList.contains('tela-cheia')) telaCheia(false);
  });
  window.addEventListener('keydown', (e) => {
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() === 'f') telaCheia(!app.classList.contains('tela-cheia'));
    else if (e.key === 'Escape' && app.classList.contains('tela-cheia')) telaCheia(false);
  });
  onLocaleChange(mostrar);
  mostrar();
}

init();
