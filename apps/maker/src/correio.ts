// SPDX-License-Identifier: MPL-2.0

/**
 * O MAKER NO CORREIO (X6, parte 1; `docs/ARQUITETURA.md` §8.1 e §8.2): o Maker se apresenta ao `Correio` do
 * `@ekfrase/motor` pelo manifesto dele (`apps/maker/ekfrase.app.json`: dono do tipo `mundo`, os encaixes de plugin), e os
 * plugins instalados neste aparelho entram com as permissões concedidas (a tela "Plugins" de Minha conta). Nenhum plugin
 * roda aqui ainda (o encaixe `geradores` vem depois); os pedidos e eventos entre os apps passam por este correio quando
 * houver quem fale com o Maker (`maker.lugares.escolher`, o Writer, X9).
 */
import { ligarPluginsGuardados } from '@ekfrase/interface';
import { Correio, lerManifestoApp, type ManifestoApp } from '@ekfrase/motor';
import manifesto from '../ekfrase.app.json';

let correio: Correio | null = null;

/** O manifesto do Maker, conferido como o Motor confere todos. */
export function manifestoDoMaker(): ManifestoApp {
  const l = lerManifestoApp(manifesto);
  if (!l.ok) throw new Error(`ekfrase.app.json: ${l.erro} em ${l.onde}`);
  return l.valor;
}

/** O correio desta página, com o Maker registrado e os plugins daqui ligados (criado na primeira vez). */
export function correioDoMaker(): Correio {
  if (correio) return correio;
  const c = new Correio();
  c.registrarApp(manifestoDoMaker());
  try {
    ligarPluginsGuardados(c);
  } catch {
    // um plugin guardado que não entra (o encaixe mudou) não impede o Maker de abrir
  }
  correio = c;
  return c;
}
