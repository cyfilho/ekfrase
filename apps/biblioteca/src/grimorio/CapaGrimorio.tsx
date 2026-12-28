// SPDX-License-Identifier: MPL-2.0

/**
 * Capa de grimório desenhada 100% por código em `<canvas>` (DEC-P007).
 */
import { useEffect, useRef } from 'preact/hooks';
import { t } from '../textos.ts';

interface PaletaCapa {
  readonly fundo: string;
  readonly lombada: string;
  readonly borda: string;
  readonly ouro: string;
  readonly texto: string;
}

const PALETAS: Record<string, PaletaCapa> = {
  '3.0': { fundo: '#3d1f3a', lombada: '#241122', borda: '#140914', ouro: '#e2b85c', texto: '#f6ebd4' },
  '3.1': { fundo: '#4e1d27', lombada: '#2d0f16', borda: '#18070b', ouro: '#e8c26b', texto: '#faf0da' },
  '3.2': { fundo: '#1f2c3f', lombada: '#121a26', borda: '#090d14', ouro: '#dfc074', texto: '#f3ebd8' },
  '3.3a': { fundo: '#28362a', lombada: '#172019', borda: '#0b100c', ouro: '#ddb963', texto: '#f4ecd8' },
  '3.3b': { fundo: '#38251d', lombada: '#211510', borda: '#120a07', ouro: '#e0b35a', texto: '#f7edd6' },
  '3.4': { fundo: '#1c3242', lombada: '#0f1e29', borda: '#071016', ouro: '#e8c468', texto: '#f6eedb' },
  '3.5': { fundo: '#3b1d2e', lombada: '#220f1a', borda: '#12070d', ouro: '#e3bb64', texto: '#f8eed9' },
  '3.6a': { fundo: '#2d2444', lombada: '#191328', borda: '#0c0914', ouro: '#e6c16c', texto: '#f6edd9' },
  '3.6b': { fundo: '#2a353b', lombada: '#182024', borda: '#0b0f12', ouro: '#dfb85f', texto: '#f5ecd7' },
  '3.7': { fundo: '#1b2b3d', lombada: '#0f1824', borda: '#070c12', ouro: '#f0cc75', texto: '#f8f0dc' },
  '3.8a': { fundo: '#1e3c32', lombada: '#11241e', borda: '#08120f', ouro: '#e0bf6d', texto: '#f4edd9' },
  '3.8b': { fundo: '#342c1d', lombada: '#1f1910', borda: '#100d08', ouro: '#deb761', texto: '#f6edd7' },
  '3.9': { fundo: '#1e2744', lombada: '#111629', borda: '#080b14', ouro: '#ebd07e', texto: '#f7f0dd' },
  '3.10': { fundo: '#422a1e', lombada: '#281810', borda: '#140b07', ouro: '#e8bf66', texto: '#f8eed9' },
};

const PADRAO: PaletaCapa = {
  fundo: '#2e1c3a',
  lombada: '#1b1024',
  borda: '#0e0814',
  ouro: '#e2b85c',
  texto: '#f6ebd4',
};

function hashSlug(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function quebrarLinhas(ctx: CanvasRenderingContext2D, texto: string, maxLargura: number, maxLinhas: number): string[] {
  const palavras = texto.split(/\s+/).filter(Boolean);
  const linhas: string[] = [];
  let atual = '';
  for (const p of palavras) {
    const teste = atual ? `${atual} ${p}` : p;
    if (ctx.measureText(teste).width <= maxLargura) {
      atual = teste;
    } else {
      if (atual) linhas.push(atual);
      atual = p;
      if (linhas.length >= maxLinhas - 1) break;
    }
  }
  if (atual && linhas.length < maxLinhas) linhas.push(atual);
  if (linhas.length === maxLinhas && palavras.join(' ').length > linhas.join(' ').length + 2) {
    linhas[maxLinhas - 1] = `${linhas[maxLinhas - 1]!.replace(/[.,;:—-]+$/, '')}…`;
  }
  return linhas;
}

function desenharSelo(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, semente: number, cor: string): void {
  ctx.save();
  ctx.strokeStyle = cor;
  ctx.fillStyle = cor;
  ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
  ctx.stroke();
  const pontas = 5 + (semente % 4);
  const passo = pontas <= 6 ? 2 : 3;
  ctx.beginPath();
  for (let i = 0; i < pontas; i++) {
    const a1 = -Math.PI / 2 + (i * Math.PI * 2) / pontas;
    const a2 = -Math.PI / 2 + (((i + passo) % pontas) * Math.PI * 2) / pontas;
    ctx.moveTo(cx + Math.cos(a1) * r * 0.78, cy + Math.sin(a1) * r * 0.78);
    ctx.lineTo(cx + Math.cos(a2) * r * 0.78, cy + Math.sin(a2) * r * 0.78);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(1.5, r * 0.14), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function CapaGrimorio({
  slug,
  titulo,
  autor,
  lote,
  largura,
}: {
  slug: string;
  titulo: string;
  autor: string;
  lote: string;
  largura: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const desenhar = () => {
      const c = ref.current;
      if (!c) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const altura = Math.round(largura * 1.46);
      c.width = Math.round(largura * dpr);
      c.height = Math.round(altura * dpr);
      c.style.width = `${largura}px`;
      c.style.height = `${altura}px`;

      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.scale(dpr, dpr);

      const pal = PALETAS[lote] ?? PADRAO;
      const semente = hashSlug(slug);

      ctx.fillStyle = pal.fundo;
      ctx.fillRect(0, 0, largura, altura);

      const lomb = Math.max(8, Math.round(largura * 0.095));
      ctx.fillStyle = pal.lombada;
      ctx.fillRect(0, 0, lomb, altura);
      ctx.fillStyle = pal.ouro;
      ctx.fillRect(lomb, 0, 1.5, altura);
      for (const frac of [0.16, 0.38, 0.62, 0.84]) {
        ctx.fillRect(2, Math.round(altura * frac), lomb - 4, 2);
      }

      const pad = Math.max(6, Math.round(largura * 0.06));
      const mx0 = lomb + pad;
      const my0 = pad;
      const mw = largura - mx0 - pad;
      const mh = altura - pad * 2;
      ctx.strokeStyle = pal.ouro;
      ctx.lineWidth = 1.25;
      ctx.strokeRect(mx0, my0, mw, mh);

      const canto = Math.max(5, Math.round(largura * 0.055));
      ctx.fillStyle = pal.ouro;
      ctx.fillRect(mx0, my0, canto, 2);
      ctx.fillRect(mx0, my0, 2, canto);
      ctx.fillRect(mx0 + mw - canto, my0, canto, 2);
      ctx.fillRect(mx0 + mw - 2, my0, 2, canto);
      ctx.fillRect(mx0, my0 + mh - 2, canto, 2);
      ctx.fillRect(mx0, my0 + mh - canto, 2, canto);
      ctx.fillRect(mx0 + mw - canto, my0 + mh - 2, canto, 2);
      ctx.fillRect(mx0 + mw - 2, my0 + mh - canto, 2, canto);

      const cx = mx0 + mw / 2;
      const cy = my0 + mh * 0.72;
      desenharSelo(ctx, cx, cy, Math.min(mw, mh) * 0.21, semente, pal.ouro);

      ctx.fillStyle = pal.texto;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const tamTitulo = Math.max(10, Math.round(largura * 0.105));
      ctx.font = `700 ${tamTitulo}px "Cormorant Garamond", Georgia, serif`;
      const linhas = quebrarLinhas(ctx, titulo, mw - 12, 4);
      let y = my0 + Math.round(mh * 0.1);
      for (const l of linhas) {
        ctx.fillText(l, cx, y);
        y += Math.round(tamTitulo * 1.15);
      }

      const tamAutor = Math.max(7.5, Math.round(largura * 0.062));
      ctx.fillStyle = pal.ouro;
      ctx.font = `700 ${tamAutor}px "Cinzel", Georgia, serif`;
      const autorCurto = quebrarLinhas(ctx, autor.replace(/\s*\([^)]*\)/g, ''), mw - 14, 2);
      let ya = my0 + mh - Math.round(tamAutor * 2.9);
      for (const a of autorCurto) {
        ctx.fillText(a, cx, ya);
        ya += Math.round(tamAutor * 1.2);
      }
    };

    desenhar();
    void document.fonts?.ready.then(desenhar);
  }, [slug, titulo, autor, lote, largura]);

  return <canvas ref={ref} class="grim-capa" role="img" aria-label={t('grimorio.obra.capa', { titulo })} />;
}
