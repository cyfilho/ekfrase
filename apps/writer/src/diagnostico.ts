// SPDX-License-Identifier: MPL-2.0

/**
 * REGISTRO DE DIAGNÓSTICO DA ABERTURA (sem textos, títulos, e-mails nem chaves).
 * Guarda os últimos 30 acontecimentos no cofre da pasta (casca e Writer OS) ou no localStorage (site).
 * Aparece em "Sobre → Detalhes técnicos" e vai junto no balão de feedback.
 */
import { ehDaNuvem } from '@ekfrase/transporte/caminhos';
import type { DiagnosticoDoNucleo } from '@ekfrase/writer-nucleo/nucleo';
import { cofreDaCasca } from './computador/casca.ts';

const CHAVE = 'ekfrase.writer.diagnostico';
const MAX_REGISTROS = 30;

export interface RegistroDiagnostico {
  readonly quando: string;
  readonly passo: string;
  readonly resultado: string;
  readonly motivo?: string;
  readonly ms?: number;
  readonly nucleo?: DiagnosticoDoNucleo;
}

const ouvintes = new Set<() => void>();

function lerBruto(): RegistroDiagnostico[] {
  try {
    const raw = cofreDaCasca ? cofreDaCasca.ler(CHAVE) : localStorage.getItem(CHAVE);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? (arr as RegistroDiagnostico[]).slice(-MAX_REGISTROS) : [];
  } catch {
    return [];
  }
}

function gravarBruto(lista: readonly RegistroDiagnostico[]): void {
  const texto = JSON.stringify(lista.slice(-MAX_REGISTROS));
  try {
    if (cofreDaCasca) cofreDaCasca.gravar(CHAVE, texto);
    else localStorage.setItem(CHAVE, texto);
  } catch {
    // sem armazenamento: segue
  }
}

export function lerDiagnostico(): RegistroDiagnostico[] {
  return lerBruto();
}

export function registrarDiagnostico(r: Omit<RegistroDiagnostico, 'quando'>): void {
  const entrada: RegistroDiagnostico = {
    quando: new Date().toISOString(),
    passo: r.passo,
    resultado: r.resultado,
    ...(r.motivo ? { motivo: r.motivo } : {}),
    ...(typeof r.ms === 'number' ? { ms: Math.round(r.ms) } : {}),
    ...(r.nucleo ? { nucleo: r.nucleo } : {}),
  };
  const lista = [...lerBruto(), entrada].slice(-MAX_REGISTROS);
  gravarBruto(lista);
  for (const f of [...ouvintes]) f();
}

export function aoMudarDiagnostico(f: () => void): () => void {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

export function textoDoDiagnostico(): string {
  const lista = lerBruto();
  if (!lista.length) return '';
  return lista
    .map((x) => {
      const partes = [x.quando, x.passo, x.resultado];
      if (x.motivo) partes.push(`motivo=${x.motivo}`);
      if (typeof x.ms === 'number') partes.push(`${x.ms}ms`);
      if (x.nucleo) {
        const rec = Object.entries(x.nucleo.recusados)
          .map(([k, v]) => `${k}:${v}`)
          .join(',');
        const ponte = x.nucleo.rede?.caminhos.find((c) => ehDaNuvem(c.id))?.capacidade;
        const redeTxt = ponte ? (ponte.disponivel ? 'ligado' : ponte.porque) : 'sem-rede';
        partes.push(
          `esp=${x.nucleo.espaco} front=${x.nucleo.fronteira}(${x.nucleo.docsNaFronteira}) tent=[${x.nucleo.tentativas.join(',')}] rec=[${rec}] rede=${redeTxt}`,
        );
      }
      return partes.join(' | ');
    })
    .join('\n');
}
