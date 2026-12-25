// SPDX-License-Identifier: MPL-2.0

/**
 * O que as telas do ciclo de vida dizem (`Ciclo.tsx`), sem desenhar: qual texto cabe em cada pergunta, o que falta das 48 h
 * e o que foi apagado junto. Separado das telas para os testes rodarem no Node (`tests/ciclo-telas.test.ts`).
 */
import type { DetalhesDaPergunta, NaLixeira, Pergunta } from '@ekfrase/sincronia';
import { aparelhoSumido, HORAS_NA_LIXEIRA } from '@ekfrase/sincronia/ciclo';
import type { T } from './tipos.ts';

const HORA = 3_600_000;

/** Os nomes que o app conhece (endereço → nome). */
export interface NomesDoCiclo {
  /** Os aparelhos da própria pessoa, também os que já saíram da conta. */
  readonly aparelhos?: Readonly<Record<string, string>>;
  /** As outras pessoas do espaço. */
  readonly pessoas?: Readonly<Record<string, string>>;
}

const nomeEm = (nomes: Readonly<Record<string, string>> | undefined, endereco: string): string => (nomes && Object.hasOwn(nomes, endereco) ? (nomes[endereco] ?? '') : '');

/** Uma data para ler, com a hora. */
export function dataEHora(idioma: string, ms: number): string {
  try {
    return new Intl.DateTimeFormat(idioma, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

/** Como o app chama o que se apaga inteiro: o Writer apaga uma história, o Maker, um mundo. */
export function coisaDoApp(app: string): 'historia' | 'mundo' | 'outro' {
  return app === 'writer' ? 'historia' : app === 'maker' ? 'mundo' : 'outro';
}

export interface TextoDaPergunta {
  readonly nome: string;
  readonly pergunta: string;
  /** O que acontece se a pessoa mantiver ou guardar. */
  readonly dica: string;
}

/** O texto de uma pergunta do ciclo. `eu` é a pessoa deste aparelho (endereço). */
export function textoDaPergunta(o: { t: T; idioma: string; pergunta: Pergunta; detalhes: DetalhesDaPergunta; nomes: NomesDoCiclo; eu: string }): TextoDaPergunta {
  const { t, idioma, pergunta: p, detalhes: d, nomes, eu } = o;
  const nome = p.nome || t('nucleo.ciclo.sem_nome');
  const onde = (aparelho: string): string => {
    const n = nomeEm(nomes.aparelhos, aparelho);
    if (aparelho === p.aparelho) return n ? t('nucleo.ciclo.onde.este_nome', { nome: n }) : t('nucleo.ciclo.onde.este');
    return n ? t('nucleo.ciclo.onde.aparelho', { nome: n }) : t('nucleo.ciclo.onde.outro');
  };
  const aqui = onde(p.aparelho);
  const { apagou } = d;
  // às vezes não se sabe de quem era o aparelho que saiu da conta; se está na lista da pessoa, era dela
  const fuiEu = apagou !== null && (apagou.pessoa === eu || (apagou.pessoa === null && nomeEm(nomes.aparelhos, apagou.aparelho) !== ''));
  const quem = (apagou?.pessoa && nomeEm(nomes.pessoas, apagou.pessoa)) || t('nucleo.ciclo.alguem');
  const data = dataEHora(idioma, apagou?.quando ?? p.quando);
  const edicao = dataEHora(idioma, d.editado ?? p.quando);

  if (p.tipo === 'perguntar-copia') {
    return { nome, pergunta: t(`nucleo.ciclo.copia.${coisaDoApp(p.app)}`, { quem, nome, data }), dica: t('nucleo.ciclo.copia.dica') };
  }
  const dica = t(p.manter === 'restaurar' ? 'nucleo.ciclo.manter.restaurar' : 'nucleo.ciclo.manter.novo');
  const com = (chave: string, mais: Record<string, string> = {}): TextoDaPergunta => ({ nome, pergunta: t(`nucleo.ciclo.conflito.${chave}`, { nome, data, ...mais }), dica });
  if (!apagou) return com('sem_fim', { aqui });
  if (p.porque === 'restaurado') return com('restaurado', { onde: d.restaurou ? onde(d.restaurou) : t('nucleo.ciclo.onde.outro') });
  if (p.porque === 'saiu') return fuiEu ? com('saiu_seu', { onde: onde(apagou.aparelho) }) : com('saiu', { quem });
  if (!fuiEu) return com('editou', { quem, aqui, edicao });
  // sem internet, a edição pode ser de antes: "voltou a editá-lo" só quando foi depois
  return com(d.editado !== null && d.editado < apagou.quando ? 'editou_antes' : 'editou_seu', { onde: onde(apagou.aparelho), aqui, edicao });
}

/** O que foi apagado de uma vez aparece numa linha só, com o nome do primeiro, e volta junto. */
export interface LoteNaLixeira {
  readonly lote: string;
  readonly espaco: string;
  readonly nome: string;
  readonly quando: number;
  readonly docs: readonly string[];
  /** Quantas coisas a pessoa apagou ali (os comentários de uma cena voltam com ela e não contam). */
  readonly quantos: number;
}

export function juntarLotes(itens: readonly NaLixeira[]): LoteNaLixeira[] {
  const grupos = new Map<string, NaLixeira[]>();
  for (const x of itens) {
    const chave = `${x.espaco} ${x.lote}`;
    const g = grupos.get(chave);
    if (g) g.push(x);
    else grupos.set(chave, [x]);
  }
  return [...grupos.values()]
    .map((g) => {
      const [primeiro] = [...g].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || a.quando - b.quando) as [NaLixeira];
      return { lote: primeiro.lote, espaco: primeiro.espaco, nome: primeiro.nome, quando: primeiro.quando, docs: g.map((x) => x.doc), quantos: Math.max(1, g.filter((x) => !x.junto).length) };
    })
    .sort((a, b) => b.quando - a.quando);
}

/**
 * Quantas horas faltam das 48, para cima (0 = menos de uma; `null` = passou). Quem decide quando sai é a nuvem, que conta de
 * quando recebeu: isto é o que o relógio de quem apagou diz.
 */
export function horasQueFaltam(quando: number, agora: number): number | null {
  const faltam = quando + HORAS_NA_LIXEIRA * HORA - agora;
  if (faltam <= 0) return null;
  return faltam < HORA ? 0 : Math.min(HORAS_NA_LIXEIRA, Math.ceil(faltam / HORA));
}

export function textoDoPrazo(t: T, quando: number, agora: number): string {
  const horas = horasQueFaltam(quando, agora);
  if (horas === null) return t('nucleo.ciclo.lixeira.passou');
  return horas === 0 ? t('nucleo.ciclo.lixeira.ultima') : t('nucleo.ciclo.lixeira.faltam', { count: horas });
}

/** O dia (`AAAA-MM-DD`, fuso de Brasília) de uma hora em ms ou de uma data da ponte. */
function dia(d: string | number): string {
  if (typeof d === 'string') return d.slice(0, 10);
  return new Date(d - 3 * HORA).toISOString().slice(0, 10);
}

/** Este aparelho não aparece há mais de um ano? O que a ponte nunca viu conta desde que entrou na conta. */
export function sumiu(a: { readonly criado: number; readonly vistoEm: string | null; readonly este: boolean }, agora: number): boolean {
  if (a.este || (!a.vistoEm && !(a.criado > 0))) return false;
  return aparelhoSumido({ hoje: dia(agora), vistoEm: a.vistoEm ? dia(a.vistoEm) : null, anotaDesde: a.criado > 0 ? dia(a.criado) : null }).avisar;
}
