// SPDX-License-Identifier: MPL-2.0

/**
 * As portas para a sincronia por uma mídia (M1), que ficam em todo app: a janela, a seção de "Rede e aparelhos" e a troca sozinha.
 * O que está atrás delas (`PorMidia.tsx`, com a cifra e os pacotes) só carrega quando é preciso.
 */
import { render, type FunctionComponent } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { PropsDaMidia } from './PorMidia.tsx';
import type { T } from './tipos.ts';

const carregar = () => import('./PorMidia.tsx');

const raizDe = (nome: string): HTMLElement => {
  const antes = document.querySelector<HTMLElement>(`[data-ekf="${nome}"]`);
  if (antes) return antes;
  const r = document.createElement('div');
  r.setAttribute('data-ekf', nome);
  document.body.append(r);
  return r;
};

/** Abre a janela "Sincronizar por uma mídia". `aoEntrar` = este aparelho entrou na conta por ela. */
export function abrirPorMidia(t: T, o: { readonly idioma?: string; readonly aoEntrar?: () => void } = {}): void {
  void carregar().then(({ JanelaDaMidia }) => {
    const raiz = raizDe('por-midia');
    render(null, raiz);
    render(<JanelaDaMidia t={t} {...o} fechar={() => render(null, raiz)} />, raiz);
  });
}

/** A mesma tela, dentro de outra (em "Rede e aparelhos"). */
export function SecaoDaMidia(p: PropsDaMidia) {
  const [Tela, setTela] = useState<FunctionComponent<PropsDaMidia> | null>(null);
  useEffect(() => {
    let vivo = true;
    void carregar().then((m) => vivo && setTela(() => m.PorMidia));
    return () => {
      vivo = false;
    };
  }, []);
  return Tela ? <Tela {...p} /> : null;
}

let ligou = false;
/** Esta página tem a sincronia por uma mídia? (Só os apps que a ligam mostram o item no menu e o link ao entrar.) */
export const sincroniaPorMidia = (): boolean => ligou;
/** Cada app chama ao abrir: a troca sozinha, o aviso de que já pode tirar a mídia e a entrega do que esperava a internet. */
export function ligarSincroniaPorMidia(t: T): void {
  if (ligou || typeof document === 'undefined') return;
  ligou = true;
  void Promise.all([carregar(), import('./troca-por-midia.ts')]).then(([{ AvisoDaTroca }, { ligarTroca }]) => {
    render(<AvisoDaTroca t={t} />, raizDe('troca-por-midia'));
    ligarTroca();
  });
}
