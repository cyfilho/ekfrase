// SPDX-License-Identifier: MPL-2.0

/**
 * O QUE A TELA DIZ DA TROCA POR UMA MÍDIA (M1 e M1d), sem tela: a frase de cada mídia e, na janela do Ekfrase Desktop, a de cada app.
 */
import { noMotor, ponteDoDesktop } from './motor.ts';
import { ponteDeTodos, type MidiaNaTela } from './troca-por-midia.ts';
import type { Contagem, LinhaDoApp } from './troca-de-todos.ts';
import type { T } from './tipos.ts';

/** O que se conta com um nome que a pessoa conhece. Do resto (a leitura da Biblioteca, o castelo) só se diz que mudou. */
const COM_NOME = new Set(['writer', 'notas', 'maker']);

const lista = (itens: readonly string[]): string => new Intl.ListFormat(globalThis.document?.documentElement.lang || 'pt-BR').format(itens);
const maiuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "o Writer", "a Biblioteca": o nome no meio de uma frase. */
export const oApp = (t: T, app: string): string => t(`nucleo.midia.o.${app}`);

function contagem(t: T, qual: 'foi' | 'veio', c: Contagem): string[] {
  const coisas = Object.entries(c).filter(([, n]) => n > 0);
  if (coisas.length === 0) return [];
  const comNome = coisas.filter(([dado]) => COM_NOME.has(dado));
  if (comNome.length === 0) return [t(`nucleo.midia.${qual}.mudou`)];
  return [t(`nucleo.midia.${qual}`, { count: comNome.reduce((s, [, n]) => s + n, 0), lista: lista(comNome.map(([dado, n]) => t(`nucleo.midia.coisa.${dado}`, { count: n }))) })];
}

/** Ao lado do nome de um app: o que foi, o que veio, ou por que não deu. */
export function textoDoApp(t: T, l: LinhaDoApp): string {
  if (l.situacao === 'trancado' && l.aberto) return t('nucleo.midia.app.trancado.aberto');
  const trocou = l.situacao === 'pronto' ? [...contagem(t, 'foi', l.foi), ...contagem(t, 'veio', l.veio)] : [];
  return trocou.length > 0 ? trocou.join(', ') : t(`nucleo.midia.app.${l.situacao}`);
}

/** Este app está com uma conta que não é a do castelo? Cada app do Desktop tem a sua (DEC-P099). */
export const comOutraConta = (l: LinhaDoApp, m: MidiaNaTela): boolean => {
  const doCastelo = m.apps?.find((x) => x.app === 'castelo')?.pessoa;
  return !!doCastelo && !!l.pessoa && l.pessoa !== doCastelo;
};

function comApps(t: T, chave: string, m: MidiaNaTela, quais: readonly LinhaDoApp[], noComeco: boolean): string {
  const apps = lista(quais.map((l) => oApp(t, l.app)));
  return t(chave, { count: quais.length, midia: m.nome, apps: noComeco ? maiuscula(apps) : apps });
}

/** A frase de uma mídia. "Já pode tirar" vale para todos os apps só na janela do Desktop: os outros só sabem de si. */
export function textoDaFase(t: T, m: MidiaNaTela): string {
  if (!m.escolhida && m.fase === 'parada') return t('nucleo.midia.fase.livre');
  const apps = m.apps ?? [];
  if (m.fase === 'falta' || m.fase === 'saiu') {
    const faltam = apps.filter((l) => l.situacao !== 'pronto' && l.situacao !== 'sem-conta');
    return comApps(t, `nucleo.midia.fase.${m.fase}`, m, faltam, false);
  }
  if (m.fase === 'pronta') {
    const semConta = apps.filter((l) => l.situacao === 'sem-conta');
    if (semConta.length > 0) return comApps(t, 'nucleo.midia.fase.pronta_menos', m, semConta, true);
    if (!m.apps && noMotor() && !ponteDeTodos()) return t(ponteDoDesktop()?.app === 'castelo' ? 'nucleo.midia.fase.pronta_castelo' : 'nucleo.midia.fase.pronta_app', { midia: m.nome });
  }
  return t(`nucleo.midia.fase.${m.fase}`, { midia: m.nome });
}

/** O texto do alto da tela, com as mídias ligadas no computador. */
export const textoDoAlto = (t: T): string => t(ponteDeTodos() ? 'nucleo.midia.texto.desktop' : noMotor() && ponteDoDesktop()?.app !== 'castelo' ? 'nucleo.midia.texto.app' : 'nucleo.midia.texto.computador');
