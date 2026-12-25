// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * As mensagens do servidor, com a cara do app em que a pessoa estava (o mesmo modelo do `Mensagem` da ponte): as cores e o
 * nome vêm de `ponte/temas-email/<app>.json`, e os textos, de `locales/<idioma>/emails.json`.
 */
import { existsSync, readFileSync } from 'node:fs';
import type { Carta } from './smtp.ts';

const TEMAS = new URL('../../../ponte/temas-email/', import.meta.url);
const LOCALES = new URL('../../../locales/', import.meta.url);
const IDIOMA_PADRAO = 'pt-BR';

type Cores = Readonly<Record<string, string>>;

export interface Tema {
  /** O id do app (o nome do arquivo). */
  readonly id: string;
  readonly nome: string;
  readonly nome_curto: string;
  /** Onde o app abre no site ("/notas/"). */
  readonly endereco: string;
  readonly logo: string;
  readonly cores: Cores;
  readonly cores_escuras?: Cores;
}

const lerJson = (u: URL): Record<string, unknown> => JSON.parse(readFileSync(u, 'utf8')) as Record<string, unknown>;

/** O tema do app, ou o do Ekfrase quando não se conhece o app. */
export function temaDo(app: string): Tema {
  const id = /^[a-z0-9-]{1,40}$/.test(app) && existsSync(new URL(`${app}.json`, TEMAS)) ? app : 'ekfrase';
  return { ...(lerJson(new URL(`${id}.json`, TEMAS)) as unknown as Omit<Tema, 'id'>), id };
}

const textos = new Map<string, Readonly<Record<string, unknown>> | null>();

function textosDe(idioma: string): Readonly<Record<string, unknown>> | null {
  if (!/^[a-zA-Z]{2,3}(-[a-zA-Z]{2,4})?$/.test(idioma)) return null;
  let t = textos.get(idioma);
  if (t === undefined) {
    const u = new URL(`${idioma}/emails.json`, LOCALES);
    textos.set(idioma, (t = existsSync(u) ? lerJson(u) : null));
  }
  return t;
}

export const temIdioma = (idioma: string): boolean => textosDe(idioma) !== null;

/** O texto no idioma pedido; o que falta nele vem do português. */
function traduzir(idioma: string, chave: string, p: Readonly<Record<string, string | number>>): string {
  const t = textosDe(idioma)?.[chave] ?? textosDe(IDIOMA_PADRAO)?.[chave] ?? chave;
  return String(t).replace(/\{(\w+)\}/g, (como, nome: string) => (Object.hasOwn(p, nome) ? String(p[nome]) : como));
}

export interface Aviso {
  readonly para: string;
  readonly tema: Tema;
  readonly idioma: string;
  /** O começo das chaves em `emails.json` (`redefinir` → `redefinir.assunto`, `.titulo`, `.botao`). */
  readonly tipo: string;
  /** Os `{parametros}` dos textos. */
  readonly p: Readonly<Record<string, string | number>>;
  /** As chaves dos parágrafos (`redefinir.ola`…). */
  readonly paragrafos: readonly string[];
  /** Para onde o botão leva. */
  readonly link: string;
}

const seguro = (t: string): string => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Um aviso escrito. `site`: o endereço público dos apps deste servidor; `servidor`: o nome dele. */
export function escrever(a: Aviso, site: string, servidor: string): Carta {
  const p = { app: a.tema.nome_curto, servidor, ...a.p };
  const t = (chave: string) => traduzir(a.idioma, chave, p);
  const titulo = t(`${a.tipo}.titulo`);
  const corpo = a.paragrafos.map(t);
  const botao = t(`${a.tipo}.botao`);
  const rodape = [t('rodape.automatico'), t('rodape.servidor'), t(a.tema.id === 'ekfrase' ? 'rodape.ekfrase' : 'rodape.familia')];
  return {
    para: a.para,
    nome: a.tema.nome,
    assunto: t(`${a.tipo}.assunto`),
    texto: `${titulo}\n\n${corpo.join('\n\n')}\n\n${botao}:\n${a.link}\n\n-- \n${rodape.join('\n')}`,
    html: html(a.tema, a.idioma, titulo, corpo, botao, a.link, rodape, `${site}/${a.tema.logo}`),
  };
}

/** Tudo com o estilo na linha, que é o que os leitores de e-mail respeitam. */
function html(tema: Tema, idioma: string, titulo: string, corpo: readonly string[], botao: string, link: string, rodape: readonly string[], logo: string): string {
  const c = tema.cores;
  const n = tema.cores_escuras;
  const serifa = `'Cormorant Garamond',Georgia,'Times New Roman',serif`;
  const texto = `'Atkinson Hyperlegible Next','Segoe UI',Arial,sans-serif`;
  const tabela = '<table role="presentation" cellspacing="0" cellpadding="0"';
  const escuro = !n
    ? ''
    : '<style>@media (prefers-color-scheme: dark){' +
      `.ek-fundo{background:${n['fundo']}!important}` +
      `.ek-papel{background:${n['papel']}!important;border-color:${n['borda']}!important}` +
      `.ek-tinta{color:${n['tinta']}!important}` +
      `.ek-suave{color:${n['tinta_suave']}!important}` +
      `.ek-botao{background:${n['destaque']}!important;border-color:${n['borda']}!important}` +
      `.ek-botao-texto{color:${n['destaque_texto']}!important}}</style>`;
  const paragrafos = corpo.map((x) => `<p class="ek-tinta" style="margin:0 0 14px;font-size:16px;line-height:1.55;color:${c['tinta']}">${seguro(x).replace(/\n/g, '<br>')}</p>`).join('');
  return (
    `<!DOCTYPE html><html lang="${seguro(idioma)}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width">` +
    `<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${seguro(titulo)}</title>${escuro}</head>` +
    `<body class="ek-fundo" style="margin:0;padding:24px 12px;background:${c['fundo']};font-family:${texto}">` +
    `${tabela} width="100%"><tr><td align="center">` +
    `${tabela} class="ek-papel" width="100%" style="max-width:560px;background:${c['papel']};border:2px solid ${c['borda']};box-shadow:6px 6px 0 rgba(0,0,0,.18)">` +
    `<tr><td style="background:${c['topo']};border-bottom:4px solid ${c['filete']};padding:14px 22px">` +
    `<img src="${seguro(logo)}" width="40" height="40" alt="" style="vertical-align:middle;image-rendering:pixelated;border:0">` +
    `<span style="vertical-align:middle;margin-left:10px;font-family:${serifa};font-size:24px;font-weight:700;color:${c['topo_texto']}">${seguro(tema.nome_curto)}</span></td></tr>` +
    `<tr><td style="padding:26px 26px 16px"><h1 class="ek-tinta" style="margin:0 0 16px;font-family:${serifa};font-size:26px;line-height:1.2;color:${c['tinta']}">${seguro(titulo)}</h1>${paragrafos}` +
    `${tabela} style="margin:22px 0 10px"><tr><td class="ek-botao" style="background:${c['destaque']};border:2px solid ${c['borda']};box-shadow:4px 4px 0 ${c['borda']}">` +
    `<a class="ek-botao-texto" href="${seguro(link)}" style="display:inline-block;padding:12px 22px;font-family:${texto};font-size:16px;font-weight:700;color:${c['destaque_texto']};text-decoration:none">${seguro(botao)}</a></td></tr></table>` +
    `<p class="ek-suave" style="margin:0 0 14px;font-size:12px;line-height:1.4;color:${c['tinta_suave']};word-break:break-all">${seguro(link)}</p>` +
    `</td></tr><tr><td class="ek-suave" style="padding:14px 26px 20px;border-top:2px solid ${c['borda']};font-size:12px;line-height:1.5;color:${c['tinta_suave']}">${rodape.map(seguro).join('<br>')}</td></tr></table></td></tr></table></body></html>`
  );
}
