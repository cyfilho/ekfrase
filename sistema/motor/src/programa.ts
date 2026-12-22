// SPDX-License-Identifier: MPL-2.0

/**
 * O PRÓPRIO MOTOR SE ATUALIZA (X12-6; docs/ARQUITETURA.md §11.4, docs/ATUALIZACOES.md §5), sem Electron, para os testes
 * rodarem no Vitest.
 *
 * - De onde: o mesmo Release `motor-v*` que traz o catálogo dos apps traz também `ekfrase-motor-<v>.atualizacao.json` +
 *   `.minisig` (comentário de confiança `Ekfrase <v> atualizacao`), os instaladores (`Ekfrase-Setup.exe` e
 *   `Ekfrase.AppImage`) e os mapas de blocos (`Ekfrase-Setup.exe.blockmap` e `Ekfrase.AppImage.blockmap`).
 * - Só a diferença: com uma cópia local de base (no Windows, `%LOCALAPPDATA%\ekfrase-motor-updater\installer.exe`, que o
 *   próprio NSIS copia ao instalar; no Linux, o `$APPIMAGE` aberto), o Motor baixa só os blocos que mudaram
 *   (`baixarComBlockmap`), confere cada bloco pelo BLAKE2b e o arquivo inteiro reconstruído pelo SHA-256 do manifesto
 *   assinado; sem base ou sem HTTP 206, baixa o arquivo inteiro com retomada e a mesma conferência.
 * - Aplicar, por sistema (decisão do Alcy, 22/12/2026):
 *   - **Linux (`AppImage`):** troca o `$APPIMAGE` no lugar logo ao preparar (`trocarNoLugar`); vale na próxima abertura ou
 *     na hora pelo botão "Reiniciar para atualizar".
 *   - **Windows (`NSIS`, `perMachine: true`):** nunca abre o UAC de surpresa; fica guardado até a pessoa apertar
 *     "Reiniciar para atualizar" ou responder "Instalar a atualização agora" ao fechar a última janela. Confere o arquivo
 *     de novo (`aindaConfere`) e chama o `elevate.exe` (`--updated /S [--force-run]`).
 *   - **Simulado** (só fora do instalador): `EKFRASE_MOTOR_PROGRAMA_VERSAO` liga; `_PAPEL`, `_BASE`, `_ALVO` e `_RELATO`.
 */
import { appendFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { aindaConfere, ehVersao, rodarInstalador, rodarInstaladorElevado, trocarNoLugar } from '@ekfrase/atualizacoes';

export const APP_PROGRAMA = 'ekfrase-motor';
export const NOME_PROGRAMA = 'Ekfrase';
/** Pasta onde o NSIS do `electron-builder` guarda a cópia do instalador atual (`<sanitizedName>-updater\installer.exe`). */
export const PASTA_CACHE_NSIS = 'ekfrase-motor-updater';
export const ARQUIVO_CACHE_NSIS = 'installer.exe';

export type JeitoDoPrograma = 'nsis' | 'appimage' | 'simulado';
export type PapelDoPrograma = 'windows' | 'linux';
export type SituacaoDoPrograma = 'em-dia' | 'disponivel' | 'baixando' | 'aplicando' | 'pronta' | 'erro';
export type ErroDoPrograma = 'sem-rede' | 'lacre' | 'sem-espaco' | 'falhou';

export interface EstadoDoPrograma {
  readonly versao: string;
  readonly situacao: SituacaoDoPrograma;
  readonly nova: string | null;
  readonly feito: number;
  readonly total: number;
  /** `true` quando usa o `.blockmap` (baixa só os blocos que mudaram). */
  readonly diferencial: boolean;
  readonly erro: ErroDoPrograma | null;
}

export interface ProntaDoPrograma {
  readonly versao: string;
  readonly arquivo: string;
  readonly sha256: string;
  readonly tamanho: number;
  readonly diferencial: boolean;
  readonly baixados: number;
}

export interface OpcoesProgramaDoMotor {
  versao: string;
  plataforma: NodeJS.Platform;
  empacotado: boolean;
  execPath: string;
  resourcesPath: string;
  localAppData: string;
  ambiente: NodeJS.ProcessEnv;
}

export type ResultadoAplicarPrograma = 'aplicou' | 'ja-trocado' | 'cancelou' | 'invalido';

export interface ConfigProgramaDoMotor {
  readonly versao: string;
  readonly papel: PapelDoPrograma;
  readonly jeito: JeitoDoPrograma;
  readonly appimage: string | null;
  /** Caminho do instalador/AppImage local de onde reaproveitar blocos que não mudaram, ou `null`. */
  baseLocal(): string | null;
  /** Chamado quando o arquivo novo chegou e passou no SHA-256 do manifesto assinado. */
  preparar(arquivo: string, versao: string, sha256: string, info: { diferencial: boolean; baixados: number; tamanho: number }): Promise<void>;
  /** Aplica a atualização pronta ao reiniciar ou sair (`abrirDepois` = reabre o Ekfrase no fim). */
  aplicar(pronta: ProntaDoPrograma, abrirDepois: boolean): Promise<ResultadoAplicarPrograma>;
}

export function configurarProgramaDoMotor(o: OpcoesProgramaDoMotor): ConfigProgramaDoMotor | null {
  const fora = (n: string): string | undefined => (o.empacotado ? undefined : o.ambiente[n] || undefined);
  const versaoSimulada = fora('EKFRASE_MOTOR_PROGRAMA_VERSAO');
  let jeito: JeitoDoPrograma | null = null;
  if (versaoSimulada) jeito = 'simulado';
  else if (o.empacotado && o.plataforma === 'win32' && existsSync(join(dirname(o.execPath), `Uninstall ${NOME_PROGRAMA}.exe`))) jeito = 'nsis';
  else if (o.empacotado && o.plataforma === 'linux' && o.ambiente['APPIMAGE'] && existsSync(o.ambiente['APPIMAGE'])) jeito = 'appimage';
  if (!jeito) return null;

  const versao = versaoSimulada ?? o.versao;
  if (!ehVersao(versao)) return null;

  const papelSimulado = fora('EKFRASE_MOTOR_PROGRAMA_PAPEL');
  const papel: PapelDoPrograma = jeito === 'simulado' ? (papelSimulado === 'linux' ? 'linux' : 'windows') : o.plataforma === 'linux' ? 'linux' : 'windows';
  const appimage = jeito === 'appimage' ? (o.ambiente['APPIMAGE'] ?? null) : null;
  const baseSimulada = fora('EKFRASE_MOTOR_PROGRAMA_BASE');
  const alvoSimulado = fora('EKFRASE_MOTOR_PROGRAMA_ALVO');
  const relato = fora('EKFRASE_MOTOR_PROGRAMA_RELATO');
  const relatar = (linha: string): void => {
    if (relato) appendFileSync(relato, `${linha}\n`);
  };

  return {
    versao,
    papel,
    jeito,
    appimage,
    baseLocal() {
      if (jeito === 'simulado') return baseSimulada && existsSync(baseSimulada) ? baseSimulada : null;
      if (jeito === 'appimage') return appimage && existsSync(appimage) ? appimage : null;
      if (!o.localAppData) return null;
      const cache = join(o.localAppData, PASTA_CACHE_NSIS, ARQUIVO_CACHE_NSIS);
      return existsSync(cache) ? cache : null;
    },
    async preparar(arquivo, v, sha256, info) {
      if (jeito === 'appimage' && appimage) await trocarNoLugar(arquivo, appimage, { sha256, executavel: true });
      else if (jeito === 'simulado' && alvoSimulado) await trocarNoLugar(arquivo, alvoSimulado, { sha256, executavel: papel === 'linux' });
      relatar(`pronta ${v} ${info.diferencial ? 'diferencial' : 'inteiro'} ${info.baixados}/${info.tamanho}`);
    },
    async aplicar(pronta, abrirDepois) {
      if (jeito === 'appimage') return 'ja-trocado';
      if (!(await aindaConfere(pronta.arquivo, pronta))) {
        relatar(`nao-confere ${pronta.versao}`);
        return 'invalido';
      }
      if (jeito === 'simulado') {
        relatar(`instalar ${pronta.versao} abrir=${abrirDepois ? 'sim' : 'nao'}`);
        return 'aplicou';
      }
      const elevador = join(o.resourcesPath, 'elevate.exe');
      if (existsSync(elevador)) {
        const aceitou = await rodarInstaladorElevado(elevador, pronta.arquivo, { abrirDepois });
        return aceitou ? 'aplicou' : 'cancelou';
      }
      rodarInstalador(pronta.arquivo, { abrirDepois, atualizado: true });
      return 'aplicou';
    },
  };
}
