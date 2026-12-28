// SPDX-License-Identifier: MPL-2.0

/**
 * Impressão mágica estilizada e exportação direta para PDF (.pdf) do Grimório Ekfrase e Livro das Sombras.
 * - Zero dependências externas (`html2canvas-pro` substituído por paginação vetorial/Canvas 2D própria).
 * - Impressão sem `<iframe>` (usa portal `@media print` no próprio documento, 100% compatível com CSP `frame-src 'none'` no Ekfrase Desktop).
 * - Exportação direta `.pdf` A4 multipágina preservando ornamentos, fontes e transcrição fonética AFI/IPA.
 */
import { carregarObra, chaveCaderno, formatarFonte, type Feitico, type NotaRodape, type ObraCompleta, type Verso } from './dados.ts';
import {
  agruparPorSecao,
  escaparHtml,
  formatarFracaoHtml,
  formatarMaterialPartes,
  formatarNotasLinhas,
  formatarPassoHtml,
  formatarTimer,
  lerEncantamento,
  lerMateriais,
  lerPassos,
  limparReferenciasFase,
  type MaterialRitual,
  type PassoRitual,
} from './formatadorRitual.ts';
import type { FeiticoPessoal, LivroSombras } from './sombras.ts';

export type SelecaoImpressao =
  | {
      readonly tipo: 'grimorio';
      readonly obraSlug: string;
      readonly obraTitulo: string;
      readonly feiticoId: string;
      readonly feiticoTitulo: string;
    }
  | {
      readonly tipo: 'proprio';
      readonly id: string;
      readonly titulo: string;
    };

export function chaveSelecao(s: SelecaoImpressao): string {
  return s.tipo === 'grimorio' ? `g::${s.obraSlug}::${s.feiticoId}` : `p::${s.id}`;
}

export interface FeiticoParaImprimir {
  readonly chave: string;
  readonly origem: 'grimorio' | 'sombras';
  readonly codigo: string;
  readonly titulo: string;
  readonly tituloOriginal: string;
  readonly categoria: string;
  readonly obraTitulo: string;
  readonly fonte: string;
  readonly momentoRitual: string;
  readonly idioma: string;
  readonly entidades: readonly string[];
  readonly tags: readonly string[];
  readonly materiais: readonly MaterialRitual[];
  readonly passos: readonly PassoRitual[];
  readonly versos: readonly Verso[];
  readonly bilingue: boolean;
  readonly notasCriticas: readonly NotaRodape[];
  readonly notasPessoais: string;
}

export interface OpcoesImpressao {
  readonly estilo: 'pergaminho' | 'classico';
  readonly modoEncantamento: 'bilingue_afi' | 'bilingue' | 'traducao' | 'original_afi';
  readonly incluirCapa: boolean;
  readonly quebraPorFeitico: boolean;
  readonly incluirNotasCriticas: boolean;
  readonly incluirNotasPessoais: boolean;
  readonly tituloColecao: string;
}

function limparInline(texto: string): string {
  return texto
    .replace(/\[\^[^\]]+\]/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim();
}

export function montarItemGrimorio(obra: ObraCompleta, feitico: Feitico, notaPessoal: string): FeiticoParaImprimir {
  const materiaisTexto = (feitico.materiais_e_ervas ?? []).join('\n');
  const passosBruto = limparInline(limparReferenciasFase(feitico.instrucao_execucao_pt ?? ''));
  const passosTexto = passosBruto
    ? passosBruto
        .split(/\n\n+/)
        .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
        .filter(Boolean)
        .join('\n')
    : '';
  const versos = feitico.possui_encantamento ? (feitico.versos ?? []) : [];
  const bilingue = Boolean(versos.length > 0 && feitico.tipo_encantamento !== 'portugues_direto');

  return {
    chave: `g::${obra.obra.slug}::${feitico.id}`,
    origem: 'grimorio',
    codigo: feitico.id,
    titulo: feitico.titulo_pt,
    tituloOriginal: feitico.titulo_original ?? '',
    categoria: feitico.categoria_principal || '',
    obraTitulo: obra.obra.titulo_pt,
    fonte: limparInline(formatarFonte(feitico.fonte)),
    momentoRitual: feitico.momento_ritual ?? '',
    idioma: feitico.idioma_encantamento ?? '',
    entidades: feitico.entidades_invocadas ?? [],
    tags: feitico.tags_secundarias ?? [],
    materiais: lerMateriais(materiaisTexto),
    passos: lerPassos(passosTexto),
    versos,
    bilingue,
    notasCriticas: (feitico.notas ?? []).map((n) => ({
      ...n,
      texto: limparInline(limparReferenciasFase(n.texto)),
    })),
    notasPessoais: notaPessoal.trim(),
  };
}

export function montarItemProprio(f: FeiticoPessoal): FeiticoParaImprimir {
  const enc = lerEncantamento(f.encantamentoTexto);
  return {
    chave: `p::${f.id}`,
    origem: 'sombras',
    codigo: 'Livro das Sombras',
    titulo: f.titulo,
    tituloOriginal: f.tituloOriginal,
    categoria: f.categoria,
    obraTitulo: f.origemGrimorio ? f.origemGrimorio.obraTitulo : 'Livro das Sombras',
    fonte: f.fonte,
    momentoRitual: f.momentoRitual,
    idioma: '',
    entidades: f.entidades,
    tags: f.tags,
    materiais: lerMateriais(f.materiaisTexto),
    passos: lerPassos(f.passosTexto),
    versos: enc.versos,
    bilingue: enc.bilingue,
    notasCriticas: [],
    notasPessoais: f.notasPessoais.trim(),
  };
}

export async function resolverItensImpressao(selecao: readonly SelecaoImpressao[], livro: LivroSombras): Promise<FeiticoParaImprimir[]> {
  const slugs = [...new Set(selecao.filter((s) => s.tipo === 'grimorio').map((s) => s.obraSlug))];
  const obrasMapa = new Map<string, ObraCompleta>();
  await Promise.all(
    slugs.map(async (slug) => {
      const doc = await carregarObra(slug);
      if (doc) obrasMapa.set(slug, doc);
    }),
  );

  const propriosMapa = new Map<string, FeiticoPessoal>(livro.proprios.map((p) => [p.id, p]));
  const resultado: FeiticoParaImprimir[] = [];

  for (const s of selecao) {
    if (s.tipo === 'proprio') {
      const p = propriosMapa.get(s.id);
      if (p) resultado.push(montarItemProprio(p));
    } else {
      const obra = obrasMapa.get(s.obraSlug);
      const feitico = obra?.feiticos.find((f) => f.id === s.feiticoId);
      if (obra && feitico) {
        const nota = livro.salvos[chaveCaderno(s.obraSlug, s.feiticoId)]?.nota ?? '';
        resultado.push(montarItemGrimorio(obra, feitico, nota));
      }
    }
  }
  return resultado;
}

const EMBLEMA_CELESTIAL_SVG = `
<svg class="gp-emblema" viewBox="0 0 180 80" width="180" height="80" aria-hidden="true">
  <g fill="none" stroke="currentColor" stroke-width="1.2">
    <circle cx="90" cy="40" r="24"/>
    <circle cx="90" cy="40" r="19" stroke-dasharray="2 3"/>
    <path d="M90 10 L95 35 L120 40 L95 45 L90 70 L85 45 L60 40 L85 35 Z" fill="currentColor" fill-opacity="0.12"/>
    <path d="M90 16 L93 37 L114 40 L93 43 L90 64 L87 43 L66 40 L87 37 Z"/>
    <path d="M48 24 A16 16 0 1 0 48 56 A12 12 0 1 1 48 24 Z" fill="currentColor" fill-opacity="0.18"/>
    <path d="M132 24 A16 16 0 1 1 132 56 A12 12 0 1 0 132 24 Z" fill="currentColor" fill-opacity="0.18"/>
    <line x1="8" y1="40" x2="32" y2="40"/>
    <line x1="148" y1="40" x2="172" y2="40"/>
    <circle cx="90" cy="40" r="3" fill="currentColor"/>
  </g>
</svg>`;

const DIVISORIA_MAGICA_SVG = `
<div class="gp-divisoria" aria-hidden="true">
  <svg viewBox="0 0 360 22" width="360" height="22">
    <g fill="none" stroke="currentColor" stroke-width="1">
      <line x1="0" y1="11" x2="132" y2="11"/>
      <line x1="228" y1="11" x2="360" y2="11"/>
      <polygon points="180,2 187,11 180,20 173,11" fill="currentColor" fill-opacity="0.22"/>
      <circle cx="154" cy="11" r="2.2" fill="currentColor"/>
      <circle cx="206" cy="11" r="2.2" fill="currentColor"/>
      <path d="M144 6 A6 6 0 1 0 144 16 A4.2 4.2 0 1 1 144 6 Z" fill="currentColor"/>
      <path d="M216 6 A6 6 0 1 1 216 16 A4.2 4.2 0 1 0 216 6 Z" fill="currentColor"/>
    </g>
  </svg>
</div>`;

const CANTONEIRA_SVG = `
<svg viewBox="0 0 42 42" width="42" height="42" aria-hidden="true">
  <g fill="none" stroke="currentColor" stroke-width="1.3">
    <path d="M2 40 L2 2 L40 2"/>
    <path d="M7 35 L7 7 L35 7" stroke-width="0.8"/>
    <path d="M2 14 Q14 14 14 2"/>
    <circle cx="11" cy="11" r="2" fill="currentColor"/>
  </g>
</svg>`;

export function cssImpressaoMagica(op: OpcoesImpressao): string {
  const perg = op.estilo === 'pergaminho';
  const fundo = perg ? '#faf4e6' : '#ffffff';
  const fundoCaixa = perg ? '#f3ead4' : '#f7f6f3';
  const tinta = perg ? '#1f1628' : '#141118';
  const tintaSuave = perg ? '#5b4a68' : '#524f57';
  const destaque = perg ? '#6b1f3b' : '#1e1a24';
  const ouro = perg ? '#9d742c' : '#4a4652';
  const bordaSuave = perg ? '#d2bc8a' : '#c8c4ce';
  const alertaFundo = perg ? '#f8e6e2' : '#f4f0f0';
  const alertaBorda = perg ? '#8f2929' : '#333333';

  return `
.gp-doc {
  --gp-fundo: ${fundo};
  --gp-caixa: ${fundoCaixa};
  --gp-tinta: ${tinta};
  --gp-suave: ${tintaSuave};
  --gp-destaque: ${destaque};
  --gp-ouro: ${ouro};
  --gp-borda: ${bordaSuave};
  --gp-alerta-fundo: ${alertaFundo};
  --gp-alerta-borda: ${alertaBorda};
  color: var(--gp-tinta);
  font-family: "Cormorant Garamond", Georgia, "Times New Roman", serif;
  font-size: 12.2pt;
  line-height: 1.52;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.gp-doc * { box-sizing: border-box; }
.gp-capa {
  position: relative;
  min-height: 24.5cm;
  padding: 2.2cm 1.8cm;
  background: var(--gp-fundo);
  border: 2px solid var(--gp-ouro);
  outline: 1px solid var(--gp-borda);
  outline-offset: -8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  break-after: page;
  page-break-after: always;
}
.gp-canto { position: absolute; color: var(--gp-ouro); width: 42px; height: 42px; pointer-events: none; }
.gp-canto.se { top: 10px; left: 10px; }
.gp-canto.sd { top: 10px; right: 10px; transform: scaleX(-1); }
.gp-canto.ie { bottom: 10px; left: 10px; transform: scaleY(-1); }
.gp-canto.id { bottom: 10px; right: 10px; transform: scale(-1, -1); }
.gp-emblema { color: var(--gp-ouro); margin-bottom: 0.7cm; }
.gp-capa-selo { font-family: "Cinzel", Georgia, serif; font-size: 9pt; letter-spacing: 0.24em; text-transform: uppercase; color: var(--gp-ouro); margin: 0 0 0.4cm; }
.gp-capa h1 { font-family: "Cinzel", "Cormorant Garamond", Georgia, serif; font-size: 27pt; font-weight: 700; color: var(--gp-destaque); margin: 0 0 0.35cm; line-height: 1.15; }
.gp-capa-sub { font-style: italic; font-size: 13pt; color: var(--gp-suave); margin: 0 0 0.9cm; }
.gp-indice { width: 100%; max-width: 14.5cm; margin-top: 0.6cm; padding: 0.6cm 0.8cm; background: var(--gp-caixa); border: 1px solid var(--gp-borda); text-align: left; }
.gp-indice h2 { font-family: "Cinzel", Georgia, serif; font-size: 10pt; letter-spacing: 0.16em; text-transform: uppercase; text-align: center; color: var(--gp-destaque); margin: 0 0 0.4cm; }
.gp-indice ol { margin: 0; padding-left: 1.3em; font-size: 11pt; }
.gp-indice li { margin: 0.18em 0; }
.gp-indice small { color: var(--gp-suave); font-style: italic; }
.gp-capa-data { margin-top: auto; padding-top: 1cm; font-family: "Cinzel", Georgia, serif; font-size: 8.5pt; letter-spacing: 0.14em; color: var(--gp-suave); text-transform: uppercase; }
.gp-feitico { position: relative; background: var(--gp-fundo); border: 1.5px solid var(--gp-ouro); padding: 1.1cm 1.15cm 1.15cm; margin-bottom: 0.9cm; }
.gp-feitico.quebra { break-before: page; page-break-before: always; }
.gp-feitico.primeiro { break-before: auto; page-break-before: auto; }
.gp-feitico-cabeca { text-align: center; margin-bottom: 0.55cm; }
.gp-feitico-kicker { font-family: "Cinzel", Georgia, serif; font-size: 8.2pt; letter-spacing: 0.18em; text-transform: uppercase; color: var(--gp-ouro); margin: 0 0 0.2cm; }
.gp-feitico h1 { font-family: "Cinzel", "Cormorant Garamond", Georgia, serif; font-size: 19pt; font-weight: 700; color: var(--gp-destaque); margin: 0; line-height: 1.2; }
.gp-subtitulo { font-style: italic; font-size: 12pt; color: var(--gp-suave); margin: 0.2cm 0 0; }
.gp-divisoria { text-align: center; color: var(--gp-ouro); margin: 0.35cm 0 0.45cm; line-height: 0; }
.gp-divisoria svg { max-width: 100%; height: auto; }
.gp-meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.22cm 0.6cm; padding: 0.35cm 0.5cm; margin-bottom: 0.55cm; background: var(--gp-caixa); border-top: 1px solid var(--gp-ouro); border-bottom: 1px solid var(--gp-ouro); font-size: 10.2pt; }
.gp-meta-item strong { font-family: "Cinzel", Georgia, serif; font-size: 7.8pt; letter-spacing: 0.08em; text-transform: uppercase; color: var(--gp-destaque); display: block; }
.gp-parte { font-family: "Cinzel", Georgia, serif; font-size: 11.2pt; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--gp-destaque); border-bottom: 1px solid var(--gp-borda); padding-bottom: 0.12cm; margin: 0.55cm 0 0.3cm; break-after: avoid; }
.gp-secao { font-family: "Cormorant Garamond", Georgia, serif; font-size: 12.2pt; font-weight: 700; font-variant: small-caps; letter-spacing: 0.04em; color: var(--gp-ouro); margin: 0.35cm 0 0.15cm; break-after: avoid; }
.gp-materiais { list-style: none; margin: 0; padding: 0 0 0 0.35cm; }
.gp-materiais li { position: relative; padding-left: 1.25em; margin: 0.16em 0; break-inside: avoid; }
.gp-materiais li::before { content: '❖'; position: absolute; left: 0; color: var(--gp-ouro); font-size: 0.8em; top: 0.08em; }
.gp-medida { color: var(--gp-suave); }
.gp-materiais b, .gp-passos b, .gp-notas-pessoais b { font-weight: 700; color: var(--gp-tinta); }
.gp-nota-mat { font-style: italic; color: var(--gp-suave); }
.gp-passos { margin: 0; padding-left: 1.55em; color: var(--gp-suave); }
.gp-passos li { margin: 0.25em 0; padding-left: 0.15em; break-inside: avoid; }
.gp-passos li::marker { color: var(--gp-ouro); font-weight: 700; }
.gp-timer-tag { display: inline-block; margin-left: 0.35em; padding: 0.02em 0.38em; border: 1px solid var(--gp-ouro); font-family: "Atkinson Hyperlegible Next", sans-serif; font-size: 8.5pt; color: var(--gp-destaque); }
.gp-tabela-enc { width: 100%; border-collapse: collapse; margin-top: 0.2cm; }
.gp-tabela-enc th { font-family: "Cinzel", Georgia, serif; font-size: 8.2pt; letter-spacing: 0.08em; text-transform: uppercase; text-align: left; padding: 0.2cm 0.3cm; background: var(--gp-caixa); border: 1px solid var(--gp-borda); color: var(--gp-destaque); }
.gp-tabela-enc td { padding: 0.22cm 0.3cm; border: 1px solid var(--gp-borda); vertical-align: top; width: 50%; }
.gp-tabela-enc tr { break-inside: avoid; }
.gp-tabela-enc tr.nova-estrofe td { border-top: 2px solid var(--gp-ouro); }
.gp-verso-orig { font-family: "Cormorant Garamond", "GFS Didot", Georgia, serif; font-size: 12.6pt; font-weight: 700; color: var(--gp-tinta); }
.gp-translit { font-style: italic; font-size: 10.6pt; color: var(--gp-suave); margin-top: 0.08cm; }
.gp-ipa { display: block; margin-top: 0.12cm; padding: 0.08cm 0.18cm; background: var(--gp-caixa); border-left: 2px solid var(--gp-ouro); font-family: "Atkinson Hyperlegible Next", "Segoe UI", sans-serif; font-size: 8.8pt; color: var(--gp-tinta); overflow-wrap: anywhere; }
.gp-versos-poema { list-style: none; margin: 0.2cm 0 0; padding: 0.35cm 0.65cm; background: var(--gp-caixa); border-left: 2.5px solid var(--gp-ouro); border-right: 2.5px solid var(--gp-ouro); }
.gp-versos-poema li { margin: 0.18em 0; break-inside: avoid; }
.gp-versos-poema li.nova-estrofe { margin-top: 0.65em; padding-top: 0.45em; border-top: 1px dashed var(--gp-borda); }
.gp-notas-criticas { margin: 0; padding-left: 1.25em; font-size: 10.4pt; }
.gp-notas-criticas li { margin: 0.2em 0; padding: 0.14cm 0.25cm; background: var(--gp-caixa); border-left: 2px solid var(--gp-ouro); break-inside: avoid; }
.gp-notas-criticas li.alerta { background: var(--gp-alerta-fundo); border-left-color: var(--gp-alerta-borda); }
.gp-nota-tipo { font-family: "Cinzel", Georgia, serif; font-size: 8pt; font-weight: 700; margin-right: 0.3em; color: var(--gp-destaque); }
.gp-notas-pessoais { padding: 0.35cm 0.5cm; background: var(--gp-caixa); border: 1px dashed var(--gp-ouro); font-style: italic; font-size: 11pt; }
.gp-notas-pessoais p { margin: 0.18em 0; }
@page { size: A4; margin: 1.5cm; }
@media print {
  body.gp-imprimindo > *:not(.gp-print-portal) { display: none !important; }
  .gp-print-portal { display: block !important; background: ${fundo}; }
}
`;
}

function renderizarFeiticoHtml(f: FeiticoParaImprimir, idx: number, op: OpcoesImpressao): string {
  const partes: string[] = [];
  const quebraCls = op.quebraPorFeitico && idx > 0 ? ' quebra' : idx === 0 && !op.incluirCapa ? ' primeiro' : '';

  partes.push(`<section class="gp-feitico${quebraCls}">`);
  partes.push(`<span class="gp-canto se">${CANTONEIRA_SVG}</span>`);
  partes.push(`<span class="gp-canto sd">${CANTONEIRA_SVG}</span>`);
  partes.push(`<span class="gp-canto ie">${CANTONEIRA_SVG}</span>`);
  partes.push(`<span class="gp-canto id">${CANTONEIRA_SVG}</span>`);

  partes.push('<header class="gp-feitico-cabeca">');
  const kicker = [f.codigo, f.categoria].filter(Boolean).join(' ✦ ');
  if (kicker) partes.push(`<p class="gp-feitico-kicker">${escaparHtml(kicker)}</p>`);
  partes.push(`<h1>${escaparHtml(f.titulo)}</h1>`);
  if (f.tituloOriginal && f.tituloOriginal !== f.titulo) {
    partes.push(`<p class="gp-subtitulo">${escaparHtml(f.tituloOriginal)}</p>`);
  }
  partes.push('</header>');
  partes.push(DIVISORIA_MAGICA_SVG);

  const metas: [string, string][] = [];
  if (f.fonte) metas.push(['Fonte', f.fonte]);
  if (f.momentoRitual) metas.push(['Momento Ritual', f.momentoRitual]);
  if (f.idioma) metas.push(['Idioma', f.idioma]);
  if (f.entidades.length > 0) metas.push(['Entidades Invocadas', f.entidades.join(', ')]);
  if (metas.length > 0) {
    partes.push('<div class="gp-meta">');
    for (const [rot, val] of metas) {
      partes.push(`<div class="gp-meta-item"><strong>${escaparHtml(rot)}</strong><span>${escaparHtml(val)}</span></div>`);
    }
    partes.push('</div>');
  }

  if (f.materiais.length > 0) {
    partes.push('<h2 class="gp-parte">Materiais, Ervas e Instrumentos</h2>');
    for (const g of agruparPorSecao(f.materiais)) {
      if (g.secao) partes.push(`<h3 class="gp-secao">${escaparHtml(g.secao)}</h3>`);
      partes.push('<ul class="gp-materiais">');
      for (const it of g.itens) {
        const p = formatarMaterialPartes(it, false);
        const medidaHtml = p.medida ? `<span class="gp-medida">${formatarFracaoHtml(p.medida)} ${escaparHtml(p.preposicao)}</span>` : '';
        const notaHtml = p.nota ? ` <span class="gp-nota-mat">(${escaparHtml(p.nota)})</span>` : '';
        partes.push(`<li>${medidaHtml}<b>${escaparHtml(p.nome)}</b>${notaHtml}</li>`);
      }
      partes.push('</ul>');
    }
  }

  if (f.passos.length > 0) {
    partes.push('<h2 class="gp-parte">Execução Ritual</h2>');
    let n = 0;
    for (const g of agruparPorSecao(f.passos)) {
      if (g.secao) partes.push(`<h3 class="gp-secao">${escaparHtml(g.secao)}</h3>`);
      partes.push(`<ol class="gp-passos" start="${n + 1}">`);
      for (const passo of g.itens) {
        n++;
        const html = formatarPassoHtml(passo.texto, f.materiais, f.entidades);
        const timerHtml = passo.timerSeg ? `<span class="gp-timer-tag">⏱ ${escaparHtml(formatarTimer(passo.timerSeg))}</span>` : '';
        partes.push(`<li>${html}${timerHtml}</li>`);
      }
      partes.push('</ol>');
    }
  }

  if (f.versos.length > 0) {
    partes.push('<h2 class="gp-parte">Encantamento</h2>');
    if (!f.bilingue || op.modoEncantamento === 'traducao') {
      partes.push('<ul class="gp-versos-poema">');
      f.versos.forEach((v, vi) => {
        const cls = v.stanza_start && vi > 0 ? ' class="nova-estrofe"' : '';
        const txt = f.bilingue ? limparInline(v.traducao_pt) : v.original;
        partes.push(`<li${cls}><span class="gp-verso-orig">${escaparHtml(txt)}</span></li>`);
      });
      partes.push('</ul>');
    } else if (op.modoEncantamento === 'original_afi') {
      partes.push('<ul class="gp-versos-poema">');
      f.versos.forEach((v, vi) => {
        const cls = v.stanza_start && vi > 0 ? ' class="nova-estrofe"' : '';
        const tr = v.transliteracao ? `<div class="gp-translit">${escaparHtml(v.transliteracao)}</div>` : '';
        const ipa = v.ipa ? `<code class="gp-ipa">${escaparHtml(v.ipa)}</code>` : '';
        partes.push(`<li${cls}><span class="gp-verso-orig">${escaparHtml(v.original)}</span>${tr}${ipa}</li>`);
      });
      partes.push('</ul>');
    } else {
      const comAfi = op.modoEncantamento === 'bilingue_afi';
      partes.push('<table class="gp-tabela-enc"><thead><tr>');
      partes.push(`<th>${comAfi ? 'Original e Fonética (AFI/IPA)' : 'Texto Original'}</th>`);
      partes.push('<th>Tradução (PT-BR)</th></tr></thead><tbody>');
      f.versos.forEach((v, vi) => {
        const cls = v.stanza_start && vi > 0 ? ' class="nova-estrofe"' : '';
        const tr = v.transliteracao ? `<div class="gp-translit">${escaparHtml(v.transliteracao)}</div>` : '';
        const ipa = comAfi && v.ipa ? `<code class="gp-ipa">${escaparHtml(v.ipa)}</code>` : '';
        partes.push(`<tr${cls}><td><div class="gp-verso-orig">${escaparHtml(v.original)}</div>${tr}${ipa}</td><td>${escaparHtml(limparInline(v.traducao_pt))}</td></tr>`);
      });
      partes.push('</tbody></table>');
    }
  }

  if (op.incluirNotasCriticas && f.notasCriticas.length > 0) {
    partes.push('<h2 class="gp-parte">Notas e Aparato Crítico</h2>');
    partes.push('<ol class="gp-notas-criticas">');
    for (const n of f.notasCriticas) {
      const alerta = /(?:segurança|alerta)/i.test(n.tipo ?? '');
      partes.push(`<li class="${alerta ? 'alerta' : ''}"><span class="gp-nota-tipo">${escaparHtml(n.tipo ?? 'N.T.')}</span>${escaparHtml(n.texto)}</li>`);
    }
    partes.push('</ol>');
  }

  if (op.incluirNotasPessoais && f.notasPessoais) {
    const linhas = formatarNotasLinhas(f.notasPessoais);
    if (linhas.length > 0) {
      partes.push('<h2 class="gp-parte">Notas do Praticante</h2>');
      partes.push('<div class="gp-notas-pessoais">');
      for (const l of linhas) {
        if (l.rotulo) partes.push(`<p><b>${escaparHtml(l.rotulo)}:</b> ${escaparHtml(l.texto)}</p>`);
        else partes.push(`<p>${escaparHtml(l.texto)}</p>`);
      }
      partes.push('</div>');
    }
  }

  partes.push('</section>');
  return partes.join('\n');
}

export function montarCorpoImpressaoHtml(itens: readonly FeiticoParaImprimir[], op: OpcoesImpressao): string {
  const blocos: string[] = [];
  if (op.incluirCapa) {
    const dataHoje = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
    blocos.push('<section class="gp-capa">');
    blocos.push(`<span class="gp-canto se">${CANTONEIRA_SVG}</span>`);
    blocos.push(`<span class="gp-canto sd">${CANTONEIRA_SVG}</span>`);
    blocos.push(`<span class="gp-canto ie">${CANTONEIRA_SVG}</span>`);
    blocos.push(`<span class="gp-canto id">${CANTONEIRA_SVG}</span>`);
    blocos.push(EMBLEMA_CELESTIAL_SVG);
    blocos.push('<p class="gp-capa-selo">✦ Grimório Ekfrase ✦</p>');
    blocos.push(`<h1>${escaparHtml(op.tituloColecao)}</h1>`);
    blocos.push(`<p class="gp-capa-sub">${itens.length === 1 ? 'Fólio Ritual' : `Seleção de ${itens.length} feitiços e rituais`}</p>`);
    if (itens.length > 1) {
      blocos.push('<div class="gp-indice"><h2>Índice dos Rituais</h2><ol>');
      for (const it of itens) {
        const sub = it.categoria ? ` <small>· ${escaparHtml(it.categoria)}</small>` : '';
        blocos.push(`<li>${escaparHtml(it.titulo)}${sub}</li>`);
      }
      blocos.push('</ol></div>');
    }
    blocos.push(`<p class="gp-capa-data">${escaparHtml(dataHoje)}</p>`);
    blocos.push('</section>');
  }

  itens.forEach((it, idx) => {
    blocos.push(renderizarFeiticoHtml(it, idx, op));
  });

  return `<div class="gp-doc">${blocos.join('\n')}</div>`;
}

/** Impressão sem `<iframe>` (100% compatível com CSP `frame-src 'none'`). */
export function imprimirDocumentoMagico(itens: readonly FeiticoParaImprimir[], op: OpcoesImpressao): void {
  const portal = document.createElement('div');
  portal.className = 'gp-print-portal';
  portal.style.display = 'none';
  portal.innerHTML = `<style>${cssImpressaoMagica(op)}</style>${montarCorpoImpressaoHtml(itens, op)}`;
  document.body.appendChild(portal);
  document.body.classList.add('gp-imprimindo');

  const limpar = () => {
    document.body.classList.remove('gp-imprimindo');
    portal.remove();
    window.removeEventListener('afterprint', limpar);
  };
  window.addEventListener('afterprint', limpar, { once: true });
  window.setTimeout(() => {
    window.print();
    window.setTimeout(limpar, 1500);
  }, 60);
}

// ---------- Exportação direta para PDF (.pdf) A4 via Canvas 2D puro (sem dependências externas) ----------

interface PaginaJpeg {
  readonly bytes: Uint8Array;
  readonly largura: number;
  readonly altura: number;
}

function gerarPdfDeJpegs(paginas: readonly PaginaJpeg[]): Uint8Array {
  const enc = new TextEncoder();
  const partes: Uint8Array[] = [];
  let offset = 0;
  const offsets: number[] = [0];

  const pushStr = (s: string) => {
    const b = enc.encode(s);
    partes.push(b);
    offset += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    partes.push(b);
    offset += b.length;
  };
  const iniciarObj = (id: number) => {
    offsets[id] = offset;
    pushStr(`${id} 0 obj\n`);
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const n = paginas.length;
  const pageIds: number[] = [];
  for (let i = 0; i < n; i++) pageIds.push(3 + i * 3);

  iniciarObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  iniciarObj(2);
  pushStr(`<< /Type /Pages /Count ${n} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>\nendobj\n`);

  const A4_W = 595.28;
  const A4_H = 841.89;

  for (let i = 0; i < n; i++) {
    const p = paginas[i]!;
    const pageId = 3 + i * 3;
    const imgId = 4 + i * 3;
    const contentId = 5 + i * 3;

    const streamStr = `q\n${A4_W.toFixed(2)} 0 0 ${A4_H.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`;
    const streamBytes = enc.encode(streamStr);

    iniciarObj(pageId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W.toFixed(2)} ${A4_H.toFixed(2)}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );

    iniciarObj(imgId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${p.largura} /Height ${p.altura} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`,
    );
    pushBytes(p.bytes);
    pushStr('\nendstream\nendobj\n');

    iniciarObj(contentId);
    pushStr(`<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushStr('endstream\nendobj\n');
  }

  const totalObjs = 3 + n * 3;
  const xrefOffset = offset;
  pushStr(`xref\n0 ${totalObjs}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id < totalObjs; id++) {
    pushStr(`${String(offsets[id]!).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const final = new Uint8Array(offset);
  let pos = 0;
  for (const parte of partes) {
    final.set(parte, pos);
    pos += parte.length;
  }
  return final;
}

function dataUrlParaBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.split(',')[1] ?? '';
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

function quebrarTextoCanvas(ctx: CanvasRenderingContext2D, texto: string, maxW: number): string[] {
  const linhas: string[] = [];
  for (const parag of texto.split(/\r?\n/)) {
    const palavras = parag.split(/\s+/).filter(Boolean);
    if (palavras.length === 0) {
      linhas.push('');
      continue;
    }
    let atual = '';
    for (const w of palavras) {
      const cand = atual ? `${atual} ${w}` : w;
      if (ctx.measureText(cand).width <= maxW) {
        atual = cand;
      } else {
        if (atual) linhas.push(atual);
        atual = w;
      }
    }
    if (atual) linhas.push(atual);
  }
  return linhas;
}

export async function gerarPdfMagico(
  itens: readonly FeiticoParaImprimir[],
  op: OpcoesImpressao,
  aoProgresso?: (atual: number, total: number) => void,
): Promise<Uint8Array> {
  if (document.fonts?.ready) await document.fonts.ready;

  const perg = op.estilo === 'pergaminho';
  const fundo = perg ? '#faf4e6' : '#ffffff';
  const caixa = perg ? '#f3ead4' : '#f7f6f3';
  const tinta = perg ? '#1f1628' : '#141118';
  const suave = perg ? '#5b4a68' : '#524f57';
  const destaque = perg ? '#6b1f3b' : '#1e1a24';
  const ouro = perg ? '#9d742c' : '#4a4652';

  const W = 1240;
  const H = 1754;
  const M = 84;
  const UTIL_W = W - M * 2;
  const MAX_Y = H - 110;

  const paginas: PaginaJpeg[] = [];
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let y = M;
  let numPag = 0;

  const finalizarPagina = () => {
    if (!canvas || !ctx) return;
    if (numPag > 0) {
      ctx.fillStyle = suave;
      ctx.font = '700 17px "Cinzel", Georgia, serif';
      ctx.textAlign = 'left';
      ctx.fillText(op.tituloColecao.slice(0, 52), M, H - 48);
      ctx.fillStyle = ouro;
      ctx.textAlign = 'right';
      ctx.fillText(`✦ ${numPag} ✦`, W - M, H - 48);
    }
    paginas.push({ bytes: dataUrlParaBytes(canvas.toDataURL('image/jpeg', 0.92)), largura: W, altura: H });
    canvas = null;
    ctx = null;
  };

  const novaPagina = (ehCapa = false) => {
    if (canvas) finalizarPagina();
    if (!ehCapa) numPag++;
    canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    ctx = canvas.getContext('2d')!;
    ctx.fillStyle = fundo;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = ouro;
    ctx.lineWidth = 3;
    ctx.strokeRect(42, 42, W - 84, H - 84);
    ctx.lineWidth = 1;
    ctx.strokeRect(52, 52, W - 104, H - 104);
    y = M + 18;
  };

  const garantirEspaco = (altura: number) => {
    if (!ctx || y + altura > MAX_Y) novaPagina(false);
  };

  const desenharParagrafo = (texto: string, fonte: string, cor: string, lh: number, recuo = 0, centro = false) => {
    if (!ctx) novaPagina(false);
    ctx!.font = fonte;
    const linhas = quebrarTextoCanvas(ctx!, texto, UTIL_W - recuo);
    for (const l of linhas) {
      garantirEspaco(lh);
      ctx!.font = fonte;
      ctx!.fillStyle = cor;
      ctx!.textAlign = centro ? 'center' : 'left';
      ctx!.fillText(l, centro ? W / 2 : M + recuo, y);
      y += lh;
    }
  };

  if (op.incluirCapa) {
    novaPagina(true);
    y = 320;
    desenharParagrafo('✦ GRIMÓRIO EKFRASE ✦', '700 22px "Cinzel", Georgia, serif', ouro, 42, 0, true);
    y += 18;
    desenharParagrafo(op.tituloColecao, '700 54px "Cinzel", Georgia, serif', destaque, 66, 0, true);
    y += 14;
    desenharParagrafo(itens.length === 1 ? 'Fólio Ritual' : `Seleção de ${itens.length} feitiços e rituais`, 'italic 28px "Cormorant Garamond", Georgia, serif', suave, 40, 0, true);
    if (itens.length > 1) {
      y += 40;
      const limite = Math.min(itens.length, 24);
      for (let i = 0; i < limite; i++) {
        const it = itens[i]!;
        desenharParagrafo(`${i + 1}. ${it.titulo}${it.categoria ? ` · ${it.categoria}` : ''}`, '600 22px "Cormorant Garamond", Georgia, serif', tinta, 32, 60, false);
      }
      if (itens.length > limite) {
        desenharParagrafo(`… e mais ${itens.length - limite} rituais`, 'italic 20px "Cormorant Garamond", Georgia, serif', suave, 30, 60, false);
      }
    }
    finalizarPagina();
  }

  for (let idx = 0; idx < itens.length; idx++) {
    aoProgresso?.(idx + 1, itens.length);
    const f = itens[idx]!;
    if (!canvas || (op.quebraPorFeitico && idx > 0)) novaPagina(false);
    else y += 26;

    const kicker = [f.codigo, f.categoria].filter(Boolean).join(' ✦ ');
    if (kicker) desenharParagrafo(kicker.toUpperCase(), '700 18px "Cinzel", Georgia, serif', ouro, 28, 0, true);
    desenharParagrafo(f.titulo, '700 38px "Cinzel", Georgia, serif', destaque, 46, 0, true);
    if (f.tituloOriginal && f.tituloOriginal !== f.titulo) {
      desenharParagrafo(f.tituloOriginal, 'italic 24px "Cormorant Garamond", Georgia, serif', suave, 32, 0, true);
    }
    y += 12;

    const metas: string[] = [];
    if (f.fonte) metas.push(`Fonte: ${f.fonte}`);
    if (f.momentoRitual) metas.push(`Momento Ritual: ${f.momentoRitual}`);
    if (f.idioma) metas.push(`Idioma: ${f.idioma}`);
    if (f.entidades.length > 0) metas.push(`Entidades: ${f.entidades.join(', ')}`);
    for (const m of metas) desenharParagrafo(m, '600 21px "Cormorant Garamond", Georgia, serif', suave, 28, 12, false);
    y += 12;

    const tituloSecao = (txt: string) => {
      garantirEspaco(54);
      y += 10;
      ctx!.font = '700 22px "Cinzel", Georgia, serif';
      ctx!.fillStyle = destaque;
      ctx!.textAlign = 'left';
      ctx!.fillText(txt.toUpperCase(), M, y);
      y += 10;
      ctx!.strokeStyle = ouro;
      ctx!.lineWidth = 1.5;
      ctx!.beginPath();
      ctx!.moveTo(M, y);
      ctx!.lineTo(W - M, y);
      ctx!.stroke();
      y += 28;
    };

    if (f.materiais.length > 0) {
      tituloSecao('Materiais, Ervas e Instrumentos');
      for (const m of f.materiais) {
        const p = formatarMaterialPartes(m, true);
        const linha = `❖ ${p.medida ? `${p.medida} ${p.preposicao}` : ''}${p.nome}${p.nota ? ` (${p.nota})` : ''}`;
        desenharParagrafo(linha, '600 23px "Cormorant Garamond", Georgia, serif', tinta, 31, 16, false);
      }
    }

    if (f.passos.length > 0) {
      tituloSecao('Execução Ritual');
      f.passos.forEach((passo, pi) => {
        const extra = passo.timerSeg ? ` [⏱ ${formatarTimer(passo.timerSeg)}]` : '';
        desenharParagrafo(`${pi + 1}. ${passo.texto.replace(/\*\*/g, '')}${extra}`, '400 23px "Cormorant Garamond", Georgia, serif', tinta, 32, 16, false);
      });
    }

    if (f.versos.length > 0) {
      tituloSecao('Encantamento');
      const comAfi = op.modoEncantamento === 'bilingue_afi' || op.modoEncantamento === 'original_afi';
      const soTrad = op.modoEncantamento === 'traducao';
      const soOrig = op.modoEncantamento === 'original_afi';
      f.versos.forEach((v, vi) => {
        if (v.stanza_start && vi > 0) y += 14;
        if (!f.bilingue || soTrad) {
          desenharParagrafo(f.bilingue ? limparInline(v.traducao_pt) : v.original, '700 24px "Cormorant Garamond", Georgia, serif', tinta, 32, 20, false);
        } else if (soOrig) {
          desenharParagrafo(v.original, '700 24px "Cormorant Garamond", "GFS Didot", Georgia, serif', tinta, 32, 20, false);
          if (v.ipa) desenharParagrafo(v.ipa, '400 18px "Atkinson Hyperlegible Next", sans-serif', suave, 26, 28, false);
        } else {
          // Layout em duas colunas lado a lado
          const colW = (UTIL_W - 28) / 2;
          ctx!.font = '700 22px "Cormorant Garamond", "GFS Didot", Georgia, serif';
          const esqOrig = quebrarTextoCanvas(ctx!, v.original, colW - 14);
          ctx!.font = '400 17px "Atkinson Hyperlegible Next", sans-serif';
          const esqIpa = comAfi && v.ipa ? quebrarTextoCanvas(ctx!, v.ipa, colW - 14) : [];
          ctx!.font = '400 22px "Cormorant Garamond", Georgia, serif';
          const dirTrad = quebrarTextoCanvas(ctx!, limparInline(v.traducao_pt), colW - 14);
          const altEsq = esqOrig.length * 29 + esqIpa.length * 23;
          const altDir = dirTrad.length * 29;
          const altBloco = Math.max(altEsq, altDir) + 16;
          garantirEspaco(altBloco);
          ctx!.fillStyle = caixa;
          ctx!.fillRect(M, y - 20, UTIL_W, altBloco - 4);
          ctx!.textAlign = 'left';
          let ye = y;
          ctx!.font = '700 22px "Cormorant Garamond", "GFS Didot", Georgia, serif';
          ctx!.fillStyle = tinta;
          for (const l of esqOrig) {
            ctx!.fillText(l, M + 10, ye);
            ye += 29;
          }
          ctx!.font = '400 17px "Atkinson Hyperlegible Next", sans-serif';
          ctx!.fillStyle = suave;
          for (const l of esqIpa) {
            ctx!.fillText(l, M + 10, ye);
            ye += 23;
          }
          let yd = y;
          ctx!.font = '400 22px "Cormorant Garamond", Georgia, serif';
          ctx!.fillStyle = tinta;
          for (const l of dirTrad) {
            ctx!.fillText(l, M + colW + 24, yd);
            yd += 29;
          }
          y += altBloco;
        }
      });
    }

    if (op.incluirNotasCriticas && f.notasCriticas.length > 0) {
      tituloSecao('Notas e Aparato Crítico');
      f.notasCriticas.forEach((n, ni) => {
        desenharParagrafo(`${ni + 1}. [${n.tipo ?? 'N.T.'}] ${n.texto}`, '400 20px "Cormorant Garamond", Georgia, serif', suave, 27, 12, false);
      });
    }

    if (op.incluirNotasPessoais && f.notasPessoais) {
      tituloSecao('Notas do Praticante');
      for (const l of formatarNotasLinhas(f.notasPessoais)) {
        desenharParagrafo(l.rotulo ? `${l.rotulo}: ${l.texto}` : l.texto, 'italic 22px "Cormorant Garamond", Georgia, serif', tinta, 30, 14, false);
      }
    }
  }

  finalizarPagina();
  return gerarPdfDeJpegs(paginas);
}

export function slugNomePdf(titulo: string): string {
  const limpo = titulo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  return `${limpo || 'grimorio-ekfrase'}.pdf`;
}
