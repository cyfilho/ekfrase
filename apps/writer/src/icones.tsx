// SPDX-License-Identifier: MPL-2.0

/**
 * Os ícones próprios do Writer, em pixel art feita por código (DEC-P007), do mesmo jeito dos ícones
 * comuns (`packages/interface/src/icones.tsx`): cada <rect> é um pixel ou uma faixa numa grade
 * 12×12, e `currentColor` faz o ícone seguir a cor do texto do botão.
 */
type Px = readonly [x: number, y: number, l?: number, a?: number];
type P = { tamanho?: number };

function Pixels({ px, tamanho = 20 }: { px: readonly Px[]; tamanho?: number }) {
  return (
    <svg class="icone-px" viewBox="0 0 12 12" width={tamanho} height={tamanho} aria-hidden="true" shape-rendering="crispEdges">
      {px.map(([x, y, l = 1, a = 1]) => (
        <rect key={`${x}-${y}-${l}-${a}`} x={x} y={y} width={l} height={a} fill="currentColor" />
      ))}
    </svg>
  );
}

// prettier-ignore
const MAIS: readonly Px[] = [[5, 2, 2, 8], [2, 5, 8, 2]];
// prettier-ignore
const MENU: readonly Px[] = [[5, 1, 2, 2], [5, 5, 2, 2], [5, 9, 2, 2]];
// O sanduíche (o menu do topo no celular, FB-0067): três barras.
const SANDUICHE: readonly Px[] = [[1, 2, 10, 2], [1, 5, 10, 2], [1, 8, 10, 2]];
// A tela cheia: os quatro cantos para fora; para sair, os quatro para dentro.
// prettier-ignore
const TELA_CHEIA: readonly Px[] = [
  [1, 1, 4, 2], [1, 3, 2, 2], [7, 1, 4, 2], [9, 3, 2, 2], [1, 9, 4, 2], [1, 7, 2, 2], [7, 9, 4, 2], [9, 7, 2, 2],
];
// prettier-ignore
const SAIR_DA_TELA_CHEIA: readonly Px[] = [
  [1, 3, 4, 2], [3, 1, 2, 2], [7, 3, 4, 2], [7, 1, 2, 2], [1, 7, 4, 2], [3, 9, 2, 2], [7, 7, 4, 2], [7, 9, 2, 2],
];
// A lupa (a paleta de comandos).
// prettier-ignore
const LUPA: readonly Px[] = [
  [3, 0, 4, 1], [2, 1, 1, 1], [7, 1, 1, 1], [1, 2, 1, 4], [8, 2, 1, 4], [2, 6, 1, 1], [7, 6, 1, 1], [3, 7, 4, 1],
  [8, 7, 1, 1], [9, 8, 1, 1], [10, 9, 1, 1], [11, 10, 1, 1], [9, 9, 1, 1], [10, 10, 1, 1],
];
// O teclado (a lista de atalhos).
// prettier-ignore
const TECLADO: readonly Px[] = [
  [0, 2, 12, 1], [0, 9, 12, 1], [0, 3, 1, 6], [11, 3, 1, 6],
  [2, 4, 1, 1], [4, 4, 1, 1], [6, 4, 1, 1], [8, 4, 1, 1], [3, 6, 1, 1], [5, 6, 1, 1], [7, 6, 1, 1], [9, 5, 1, 2],
];
// A lâmpada (ideias).
// prettier-ignore
const LAMPADA: readonly Px[] = [[4, 0, 4, 1], [3, 1, 6, 1], [2, 2, 8, 4], [3, 6, 6, 1], [4, 7, 4, 1], [4, 9, 4, 1], [5, 11, 2, 1]];
// prettier-ignore
const LIXEIRA: readonly Px[] = [[4, 0, 4, 1], [1, 1, 10, 1], [2, 3, 1, 8], [9, 3, 1, 8], [3, 10, 6, 1], [4, 4, 1, 5], [7, 4, 1, 5]];
// O relógio (o histórico da cena).
// prettier-ignore
const RELOGIO: readonly Px[] = [
  [4, 0, 4, 1], [2, 1, 2, 1], [8, 1, 2, 1], [1, 2, 1, 2], [10, 2, 1, 2], [0, 4, 1, 4], [11, 4, 1, 4],
  [1, 8, 1, 2], [10, 8, 1, 2], [2, 10, 2, 1], [8, 10, 2, 1], [4, 11, 4, 1], [5, 3, 1, 4], [6, 6, 3, 1],
];
// prettier-ignore
const VOLTAR: readonly Px[] = [[1, 5, 10, 2], [2, 4, 1, 4], [3, 3, 1, 6], [4, 2, 1, 8]];
// A folha com linhas (as notas da cena, a ficha).
// prettier-ignore
const NOTAS: readonly Px[] = [[2, 0, 8, 1], [2, 11, 8, 1], [1, 0, 1, 12], [10, 0, 1, 12], [3, 3, 6, 1], [3, 5, 6, 1], [3, 7, 4, 1]];
// O aviso: a placa com o "!".
// prettier-ignore
const AVISO: readonly Px[] = [[0, 0, 12, 1], [0, 11, 12, 1], [0, 1, 1, 10], [11, 1, 1, 10], [5, 2, 2, 5], [5, 8, 2, 2]];
// A alça de arrastar: seis pontos.
// prettier-ignore
const ALCA: readonly Px[] = [[3, 1, 2, 2], [7, 1, 2, 2], [3, 5, 2, 2], [7, 5, 2, 2], [3, 9, 2, 2], [7, 9, 2, 2]];
// A seta que sobe (enviando para a nuvem).
// prettier-ignore
const SOBE: readonly Px[] = [[5, 1, 2, 10], [4, 2, 4, 1], [3, 3, 6, 1], [2, 4, 8, 1]];
// A pena (escrever).
// prettier-ignore
const PENA: readonly Px[] = [
  [8, 0, 3, 1], [7, 1, 4, 1], [6, 2, 5, 1], [5, 3, 5, 1], [4, 4, 5, 1], [4, 5, 4, 1], [3, 6, 4, 1], [3, 7, 3, 1],
  [2, 8, 2, 1], [1, 9, 2, 1], [0, 10, 2, 1], [0, 11, 1, 1],
];

// O alfinete (fixar uma ideia): a cabeça redonda e a ponta.
// prettier-ignore
const ALFINETE: readonly Px[] = [[4, 0, 4, 1], [3, 1, 6, 3], [4, 4, 4, 1], [2, 5, 8, 1], [5, 6, 2, 3], [5, 9, 2, 1], [5, 10, 1, 2]];
// A bandeja com a seta para cima (importar: o arquivo sobe para o app).
// prettier-ignore
const ENTRA: readonly Px[] = [[5, 0, 2, 1], [4, 1, 4, 1], [3, 2, 6, 1], [5, 3, 2, 6], [0, 8, 1, 4], [11, 8, 1, 4], [0, 11, 12, 1]];

export const IconeAlfinete = (p: P) => <Pixels px={ALFINETE} {...p} />;
export const IconeEntra = (p: P) => <Pixels px={ENTRA} {...p} />;
export const IconeMais = (p: P) => <Pixels px={MAIS} {...p} />;
export const IconeMenu = (p: P) => <Pixels px={MENU} {...p} />;
export const IconeTelaCheia = ({ cheia, ...p }: P & { cheia: boolean }) => <Pixels px={cheia ? SAIR_DA_TELA_CHEIA : TELA_CHEIA} {...p} />;
export const IconeSanduiche = (p: P) => <Pixels px={SANDUICHE} {...p} />;
export const IconeLupa = (p: P) => <Pixels px={LUPA} {...p} />;
// a engrenagem é comum a todo app (packages/interface): ajustes e, no Writer OS, o menu do sistema
export { IconeEngrenagem } from '@ekfrase/interface';
export const IconeTeclado = (p: P) => <Pixels px={TECLADO} {...p} />;
export const IconeLampada = (p: P) => <Pixels px={LAMPADA} {...p} />;
export const IconeLixeira = (p: P) => <Pixels px={LIXEIRA} {...p} />;
export const IconeRelogio = (p: P) => <Pixels px={RELOGIO} {...p} />;
export const IconeVoltar = (p: P) => <Pixels px={VOLTAR} {...p} />;
export const IconeNotas = (p: P) => <Pixels px={NOTAS} {...p} />;
export const IconeAviso = (p: P) => <Pixels px={AVISO} {...p} />;
export const IconeAlca = (p: P) => <Pixels px={ALCA} {...p} />;
export const IconeSobe = (p: P) => <Pixels px={SOBE} {...p} />;
export const IconePena = (p: P) => <Pixels px={PENA} {...p} />;

// O botão de ligar (o painel do sistema do Writer OS): o aro aberto em cima e o traço do meio.
// prettier-ignore
const LIGAR: readonly Px[] = [
  [5, 0, 2, 6], [2, 2, 2, 1], [8, 2, 2, 1], [1, 3, 1, 2], [10, 3, 1, 2], [0, 5, 1, 3], [11, 5, 1, 3],
  [1, 8, 1, 1], [10, 8, 1, 1], [2, 9, 1, 1], [9, 9, 1, 1], [3, 10, 6, 1],
];
export const IconeLigar = (p: P) => <Pixels px={LIGAR} {...p} />;

// O painel do sistema do Writer OS: uma tela de computador (o botão de ligar é só do "Desligar").
// prettier-ignore
const SISTEMA: readonly Px[] = [[1, 1, 10, 1], [1, 2, 1, 6], [10, 2, 1, 6], [1, 8, 10, 1], [5, 9, 2, 1], [3, 10, 6, 1]];
export const IconeSistema = (p: P) => <Pixels px={SISTEMA} {...p} />;

// O cadeado (a VPN ligada, ao lado da bateria no Writer OS): a alça em cima e o corpo com o buraco da chave.
// prettier-ignore
const CADEADO: readonly Px[] = [[4, 0, 4, 1], [3, 1, 1, 4], [8, 1, 1, 4], [2, 5, 8, 2], [2, 7, 4, 2], [7, 7, 3, 2], [2, 9, 8, 3]];
export const IconeCadeado = (p: P) => <Pixels px={CADEADO} {...p} />;

// O balão de comentário (X9-4).
// prettier-ignore
const COMENTARIO: readonly Px[] = [
  [1, 1, 10, 1], [0, 2, 1, 6], [11, 2, 1, 6], [1, 8, 3, 1], [6, 8, 5, 1], [3, 9, 1, 2], [4, 10, 1, 1], [5, 9, 1, 1],
  [3, 4, 6, 1], [3, 6, 4, 1],
];
export const IconeComentario = (p: P) => <Pixels px={COMENTARIO} {...p} />;

// Dois balões de conversa (X9-4).
// prettier-ignore
const CONVERSA: readonly Px[] = [
  [0, 1, 7, 1], [0, 2, 1, 4], [7, 2, 1, 3], [0, 6, 3, 1], [2, 7, 1, 2], [5, 5, 6, 1], [11, 6, 1, 4], [5, 10, 4, 1], [9, 11, 1, 1], [4, 6, 1, 4],
];
export const IconeConversa = (p: P) => <Pixels px={CONVERSA} {...p} />;

// Lista de alterações (X9-4).
// prettier-ignore
const ALTERACOES: readonly Px[] = [
  [1, 2, 2, 2], [4, 2, 7, 2], [1, 5, 2, 2], [4, 5, 7, 2], [1, 8, 2, 2], [4, 8, 7, 2],
];
export const IconeAlteracoes = (p: P) => <Pixels px={ALTERACOES} {...p} />;

// Os do painel Aa da folha rica (W3), os mesmos do Notas (`packages/notas/src/tela/icones.tsx`).
// prettier-ignore
const F_NEGRITO: readonly Px[] = [[2, 1, 6, 2], [2, 3, 3, 7], [7, 3, 2, 2], [5, 5, 3, 2], [8, 7, 2, 2], [2, 9, 7, 2]];
// prettier-ignore
const F_ITALICO: readonly Px[] = [[5, 1, 5, 2], [6, 3, 2, 2], [5, 5, 2, 2], [4, 7, 2, 2], [2, 9, 5, 2]];
// prettier-ignore
const F_AA: readonly Px[] = [[2, 2, 3, 1], [1, 3, 1, 9], [5, 3, 1, 9], [2, 7, 3, 1], [8, 6, 3, 1], [10, 7, 1, 5], [8, 8, 2, 1], [7, 9, 1, 2], [8, 11, 2, 1]];
// prettier-ignore
const F_SUBLINHADO: readonly Px[] = [[2, 0, 2, 7], [8, 0, 2, 7], [3, 7, 6, 2], [1, 11, 10, 1]];
// prettier-ignore
const F_RISCADO: readonly Px[] = [[3, 1, 6, 2], [2, 3, 2, 2], [4, 5, 4, 1], [0, 6, 12, 1], [8, 7, 2, 2], [2, 9, 7, 2]];
// prettier-ignore
const F_MARCADORES: readonly Px[] = [[1, 1, 2, 2], [1, 5, 2, 2], [1, 9, 2, 2], [5, 2, 7, 1], [5, 6, 7, 1], [5, 10, 7, 1]];
// prettier-ignore
const F_TRACOS: readonly Px[] = [[0, 2, 3, 1], [0, 6, 3, 1], [0, 10, 3, 1], [5, 2, 7, 1], [5, 6, 7, 1], [5, 10, 7, 1]];
// prettier-ignore
const F_NUMERADA: readonly Px[] = [[0, 0, 1, 1], [1, 0, 1, 3], [0, 4, 2, 1], [1, 5, 1, 1], [0, 6, 2, 1], [0, 8, 2, 1], [1, 9, 1, 1], [0, 10, 2, 1], [1, 10, 1, 1], [4, 1, 8, 1], [4, 5, 8, 1], [4, 9, 8, 1]];
// prettier-ignore
const F_AVANCAR: readonly Px[] = [[0, 2, 1, 5], [1, 3, 1, 3], [2, 4, 1, 1], [5, 1, 7, 1], [5, 4, 7, 1], [5, 7, 7, 1], [0, 10, 12, 1]];
// prettier-ignore
const F_RECUAR: readonly Px[] = [[2, 2, 1, 5], [1, 3, 1, 3], [0, 4, 1, 1], [5, 1, 7, 1], [5, 4, 7, 1], [5, 7, 7, 1], [0, 10, 12, 1]];

export const IconeAa = (p: P) => <Pixels px={F_AA} {...p} />;
export const IconeNegrito = (p: P) => <Pixels px={F_NEGRITO} {...p} />;
export const IconeItalico = (p: P) => <Pixels px={F_ITALICO} {...p} />;
export const IconeSublinhado = (p: P) => <Pixels px={F_SUBLINHADO} {...p} />;
export const IconeRiscado = (p: P) => <Pixels px={F_RISCADO} {...p} />;
export const IconeMarcadores = (p: P) => <Pixels px={F_MARCADORES} {...p} />;
export const IconeTracos = (p: P) => <Pixels px={F_TRACOS} {...p} />;
export const IconeNumerada = (p: P) => <Pixels px={F_NUMERADA} {...p} />;
export const IconeAvancar = (p: P) => <Pixels px={F_AVANCAR} {...p} />;
export const IconeRecuar = (p: P) => <Pixels px={F_RECUAR} {...p} />;
