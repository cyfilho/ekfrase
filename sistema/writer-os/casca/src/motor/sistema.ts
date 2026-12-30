// SPDX-License-Identifier: MPL-2.0

/**
 * O SISTEMA do Writer OS (parte do Motor; PLANO §6.4 e §7): o que o painel do sistema e o primeiro uso
 * pedem ao Linux, sempre como o usuário `writer`, sem root, pelos programas do sistema que falam com o
 * D-Bus. O polkit da imagem (`sistema/writer-os/imagem/raiz/etc/polkit-1/rules.d/50-ekfrase.rules`)
 * libera só isto, e só na sessão ativa:
 *
 * - Wi-Fi: `nmcli` (NetworkManager: `network-control`, `wifi.scan`, `settings.modify.own`; as conexões
 *   são do `writer`, `connection.permissions user:writer`);
 * - VPN (PLANO §7): importar, pelo socket do `ekfrase-vpn.socket` (root: o `nmcli connection import` cria conexão sem
 *   dono, que o polkit nega ao writer; o serviço a dá ao writer); ligar, desligar e esquecer, o `nmcli` como writer;
 * - instalar no computador (PLANO §8c): o socket do `ekfrase-instalar.socket` (só o grupo `writer` abre), que aceita
 *   só `consultar`, `instalar <disco> <levar|nao-levar>` e `apagar-tudo <disco> <bytes> <levar|nao-levar>` (W3f);
 *   quem mexe no disco é o serviço (root), nunca a casca;
 * - discos: `lsblk` (ler) e `udisksctl` (montar, desmontar, desligar), **só no barramento USB**
 *   (§6.1b: pendrive, SSD portátil e HD externo; o disco interno nem aparece para o udisks2);
 * - brilho, desligar, reiniciar: `busctl` (logind); fuso: `timedatectl`; bateria: `/sys`.
 *
 * Duas versões: `SistemaLinux` (a de verdade) e `SistemaSimulado` (para os testes e os prints fora do
 * pendrive, no Windows também). Nenhum comando passa por shell: `execFile` com a lista de argumentos.
 */
import type { Bateria, Cabo, DiscoInterno, DiscoUSB, ErroInstalar, ErroVpn, InfoInstalacao, PassoInstalar, RedeWifi, RespostaSistema } from '@ekfrase/writer-nucleo';
import { execFile } from 'node:child_process';
import { connect } from 'node:net';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { release } from 'node:os';
import { join } from 'node:path';
import { lerConectividade, type Conectividade } from './portal-regras.ts';
import { erroDoOpenconnect, filtrarVpn, IMPRESSAO_SIMULADA, lerAutenticacao, type ErroOpenconnect, type ProtocoloVpn, type TipoVpn } from './vpn-regras.ts';

/** Os teclados do primeiro uso e do painel (o `ekfrase-sessao.sh` da imagem conhece os mesmos). */
export const TECLADOS = [
  'br', 'us', 'us-intl', 'gb', 'pt', 'es', 'latam', 'fr', 'ca', 'be', 'ch', 'ch-fr', 'de', 'it',
  'se', 'no', 'dk', 'fi', 'pl', 'tr', 'us-dvorak', 'us-colemak',
] as const;

/** Os fusos da lista (o primeiro é o padrão). Os do Brasil primeiro. */
export const FUSOS = [
  'America/Sao_Paulo',
  'America/Bahia',
  'America/Fortaleza',
  'America/Recife',
  'America/Belem',
  'America/Manaus',
  'America/Cuiaba',
  'America/Porto_Velho',
  'America/Boa_Vista',
  'America/Rio_Branco',
  'America/Noronha',
  'Europe/Lisbon',
  'America/Argentina/Buenos_Aires',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Madrid',
  'Europe/Paris',
  'Europe/Berlin',
  'Africa/Luanda',
  'Africa/Maputo',
  'Asia/Tokyo',
  'UTC',
] as const;

/** Onde as coisas do sistema ficam (na imagem, `/run/ekfrase` e `/dados`; simulado, numa pasta de testes). */
export interface Caminhos {
  /** `/run/ekfrase`: `dados.json` (o que o `ekfrase-dados.service` achou) e o `sistema.json` sem partição. */
  run: string;
  /** Onde a partição de dados está montada (`/dados`). */
  dados: string;
  /** A memória (`/run/ekfrase/ram`, tmpfs de 256 MB). */
  ram: string;
  /** Só na imagem de teste: onde o agente de teste escreve o relato. */
  teste: string | null;
}

export interface Sistema {
  readonly simulado: boolean;
  readonly caminhos: Caminhos;
  redes(): Promise<RedeWifi[]>;
  conectar(ssid: string, senha: string | null): Promise<RespostaSistema>;
  /** Uma rede guardada no cofre volta ao NetworkManager (as conexões dele vivem na memória). */
  lembrarRede(ssid: string, senha: string | null): Promise<void>;
  esquecer(ssid: string): Promise<void>;
  /** A internet por cabo (Ethernet), ou `null` se não há placa. */
  cabo(): Promise<Cabo | null>;
  conectarCabo(): Promise<RespostaSistema>;
  /**
   * A internet de verdade (o teste de conectividade do NetworkManager; PLANO §7, o portal cativo). `conferir` (o padrão)
   * pede ao NetworkManager um teste AGORA; sem ele, a última resposta (a vigia da VPN pergunta assim, sem tráfego).
   */
  conectividade(conferir?: boolean): Promise<Conectividade>;
  /** O endereço `http` do teste de conectividade: é o que a janela do portal abre (`null` = sem teste). */
  enderecoDoTeste(): string | null;
  /** As VPNs que o NetworkManager tem agora (WireGuard e OpenVPN). */
  vpns(): Promise<VpnDoSistema[]>;
  /** Importa (o `ekfrase-vpn.service` confere o arquivo de novo e dá a conexão ao writer). */
  importarVpn(tipo: TipoVpn, nome: string, texto: string): Promise<{ ok: true } | { ok: false; erro: ErroVpn }>;
  /** Liga (no OpenVPN que pede, com o usuário e a senha). */
  ligarVpn(nome: string, usuario: string | null, senha: string | null): Promise<RespostaSistema>;
  /** Cria a conexão de uma VPN de empresa (o `criar openconnect …` do `ekfrase-vpn.service`; W5a). */
  criarVpnEmpresa(nome: string, protocolo: ProtocoloVpn, servidor: string): Promise<{ ok: true } | { ok: false; erro: ErroVpn }>;
  /**
   * Liga uma VPN de empresa: autentica como writer (`openconnect --authenticate`, sem túnel nem root) e passa o cookie,
   * o servidor e o certificado ao NetworkManager (o `passwd-file`, na memória, apagado logo). O cookie nunca vai ao
   * disco nem ao cofre.
   */
  ligarVpnEmpresa(nome: string, d: LigarVpnEmpresa): Promise<{ ok: true } | { ok: false; erro: ErroOpenconnect; impressao?: string }>;
  /** Só o agente de teste: o que o openconnect e o nmcli escreveram na última tentativa de ligar uma VPN de empresa. */
  readonly ultimaSaidaVpn?: string;
  desligarVpn(nome: string): Promise<boolean>;
  esquecerVpn(nome: string): Promise<void>;
  /** Só o agente de teste: o dono da conexão (`connection.permissions`; tem de ser `user:writer`). */
  donoDaConexao(nome: string): Promise<string | null>;
  bateria(): Promise<Bateria | null>;
  brilho(passo?: number): Promise<number | null>;
  usarFuso(id: string): Promise<boolean>;
  discos(): Promise<DiscoUSB[]>;
  /** Monta pelo udisks2 e devolve onde (ou `null`). */
  montar(id: string): Promise<string | null>;
  ejetar(id: string): Promise<RespostaSistema>;
  /** Só o agente de teste: tenta montar o disco interno (tem de ser negado). */
  montarInterno(): Promise<'negado' | 'montou' | 'sem-disco'>;
  /** O que há no computador para instalar o Writer OS (PLANO §8c); `null` se o serviço não respondeu. */
  consultarInstalacao(): Promise<InfoInstalacao | null>;
  /**
   * Instala no disco interno `disco` (o serviço confere tudo de novo). Com `apagar` (o tamanho do disco em bytes, o que
   * a tela mostrou): APAGA o disco inteiro e instala nele (W3f; o nome digitado a `WriterOS.instalar` já conferiu).
   */
  instalar(disco: string, levar: boolean, aoPasso: (passo: PassoInstalar, feito: number, total: number) => void, apagar?: number): Promise<{ ok: true } | { ok: false; erro: ErroInstalar }>;
  /** As luzes do Num Lock e do Caps Lock, como o kernel as conta (existem mesmo sem a luz de verdade no teclado). */
  luzesDoTeclado(): { num: boolean | null; caps: boolean | null };
  /** O fabricante do computador, como o firmware diz (`/sys/class/dmi/id/sys_vendor`; vazio se não diz). */
  fabricante(): string;
  /** As duas cópias do sistema (o `estado` do ekfrase-atualizar.sh); `null` se o serviço não respondeu. */
  estadoBoot(): Promise<EstadoBoot | null>;
  /** Grava a versão já baixada em `<dados>/Ekfrase Writer/.atualizacao/<versão>/` na cópia de reserva. */
  aplicarAtualizacao(versao: string, aoPasso: (passo: PassoAtualizar, feito: number, total: number) => void): Promise<{ ok: true } | { ok: false; erro: ErroAplicar }>;
  /** A janela abriu pela cópia nova: ela passa a valer. */
  confirmarBoot(): Promise<boolean>;
  /** O canal da imagem (`/etc/ekfrase/canal`): a de teste vê as pré-releases de teste. */
  canal(): 'estavel' | 'teste';
  /**
   * Só o app (docs/ATUALIZACOES.md §8, U3): a base deste sistema (`/etc/ekfrase/base`), que o pacote do app tem de
   * repetir; `null` numa imagem de antes da U3 (então só a imagem inteira).
   */
  base(): string | null;
  /** Grava o pacote do app já baixado em `<dados>/Ekfrase Writer/.atualizacao/app-<versão>/` na partição de boot. */
  aplicarApp(versao: string, aoPasso: (passo: PassoAtualizar, feito: number, total: number) => void): Promise<{ ok: true } | { ok: false; erro: ErroAplicar }>;
  /** A janela abriu pelo app novo: ele passa a valer. */
  confirmarApp(): Promise<boolean>;
  /** A casca vai sair para reabrir com o app novo: o que passa ao Writer seguinte (a senha e o lugar), por 60 s, no chaveiro do kernel. */
  guardarPassagem(dados: string): Promise<boolean>;
  /** O Writer novo pega o que o de antes deixou (e apaga na hora); `null` se não há. */
  tirarPassagem(): Promise<string | null>;
  /** Avisa a sessão que a saída é para reabrir com o app novo (o arquivo `reabrir` em `/run/ekfrase/sessao`). */
  pedirReabrir(): void;
  desligar(): Promise<void>;
  reiniciar(): Promise<void>;
  versao(): string;
  kernel(): string;
  secureBoot(): 'ligado' | 'desligado' | 'desconhecido';
}

/** Uma VPN como o NetworkManager a vê. */
export interface VpnDoSistema {
  nome: string;
  tipo: TipoVpn | 'openconnect';
  ligada: boolean;
}

/** O que ligar uma VPN de empresa precisa (o `pin` é a impressão do certificado em que a pessoa confiou). */
export interface LigarVpnEmpresa {
  protocolo: ProtocoloVpn;
  servidor: string;
  usuario: string;
  senha: string;
  codigo: string | null;
  pin: string | null;
}

/** Os plugins de VPN do NetworkManager que a casca conhece (o `vpn.service-type`). */
const SERVICOS_VPN: Record<string, 'openvpn' | 'openconnect'> = {
  'org.freedesktop.NetworkManager.openvpn': 'openvpn',
  'org.freedesktop.NetworkManager.openconnect': 'openconnect',
};

/** A resposta do `ekfrase-vpn.sh` (`ok` | `erro <código>`) no erro que a tela conhece. */
export function lerRespostaVpn(linha: string | null): { ok: true } | { ok: false; erro: ErroVpn } {
  const l = (linha ?? '').trim();
  if (l === 'ok') return { ok: true };
  const c = /^erro ([a-z]+)$/.exec(l)?.[1];
  if (c === 'grande' || c === 'proibida' || c === 'arquivo') return { ok: false, erro: c };
  if (c === 'importar' || c === 'tipo' || c === 'nome' || c === 'pedido') return { ok: false, erro: 'invalido' };
  if (c === 'servidor') return { ok: false, erro: 'servidor' };
  if (c === 'dono') return { ok: false, erro: 'negado' };
  return { ok: false, erro: 'falhou' };
}

/**
 * As VPNs da lista do `nmcli -t -f NAME,TYPE,STATE connection show`. O TYPE `vpn` é de um plugin: qual, diz o
 * `vpn.service-type` de cada uma (`servicos`, pelo nome; W5a); plugin que a casca não conhece fica de fora.
 */
export function lerVpnsNmcli(saida: string, servicos: ReadonlyMap<string, string> = new Map()): VpnDoSistema[] {
  const lista: VpnDoSistema[] = [];
  for (const linha of saida.split('\n')) {
    const [nome, tipo, estado] = camposNmcli(linha.replace(/\r$/, ''));
    if (!nome || (tipo !== 'wireguard' && tipo !== 'vpn')) continue;
    const t = tipo === 'wireguard' ? 'wireguard' : SERVICOS_VPN[servicos.get(nome) ?? ''];
    if (!t) continue;
    lista.push({ nome, tipo: t, ligada: estado === 'activated' });
  }
  return lista;
}

/** Os nomes das conexões de TYPE `vpn` (as que precisam do `vpn.service-type` para saber o plugin). */
export function nomesVpnPlugin(saida: string): string[] {
  const nomes: string[] = [];
  for (const linha of saida.split('\n')) {
    const [nome, tipo] = camposNmcli(linha.replace(/\r$/, ''));
    if (nome && tipo === 'vpn') nomes.push(nome);
  }
  return nomes;
}

/** O Writer tem uma pasta com textos neste disco montado? */
export const temWriter = (montado: string | null): boolean => !!montado && existsSync(join(montado, 'Ekfrase Writer', 'dados', 'cofre.db'));

// ======================================================================================
// instalar no computador: o que o ekfrase-instalar.sh responde (linhas com TAB)
// ======================================================================================

const PASSOS: readonly PassoInstalar[] = ['apagar', 'particoes', 'copiar', 'conferir', 'textos', 'entrada'];
const ERROS_INSTALAR: readonly ErroInstalar[] = ['sem-espaco', 'nao-gpt', 'nao-uefi', 'ja-instalado', 'nao-usb', 'disco', 'copia', 'textos', 'entrada', 'ocupado', 'confirmacao', 'falhou'];
const numero = (s: string | undefined): number => (s && /^[0-9]+$/.test(s) ? Number(s) : 0);

/** Lê a resposta do `consultar` (`null` se ela não chegou ao `fim`). */
export function lerConsulta(texto: string): InfoInstalacao | null {
  const info: InfoInstalacao = { uefi: false, discos: [] };
  let fim = false;
  for (const linha of texto.split('\n')) {
    const c = linha.replace(/\r$/, '').split('\t');
    if (c[0] === 'uefi') info.uefi = c[1] === 'sim';
    else if (c[0] === 'disco' && c[1]) {
      info.discos.push({ id: c[1], tamanho: numero(c[2]), livreInicio: numero(c[3]), livre: numero(c[4]), tabela: c[5] || 'nenhuma', writer: c[6] === 'sim', modelo: c[7] ?? '', partes: [] });
    } else if (c[0] === 'parte') {
      const d = info.discos.find((x) => x.id === c[1]);
      d?.partes.push({ inicio: numero(c[2]), tamanho: numero(c[3]), fs: c[4] ?? '', nome: c[5] ?? '', rotulo: c[6] ?? '' });
    } else if (c[0] === 'fim') fim = true;
  }
  for (const d of info.discos) d.partes.sort((a, b) => a.inicio - b.inicio);
  return fim ? info : null;
}

/** Uma linha do progresso do `instalar`: o passo, o fim (`ok`) ou o erro. */
export function lerLinhaInstalar(linha: string): { passo: PassoInstalar; feito: number; total: number } | { ok: true } | { ok: false; erro: ErroInstalar } | null {
  const c = linha.replace(/\r$/, '').split('\t');
  if (c[0] === 'passo' && (PASSOS as readonly string[]).includes(c[1] ?? '')) return { passo: c[1] as PassoInstalar, feito: numero(c[2]), total: numero(c[3]) };
  if (c[0] === 'ok') return { ok: true };
  if (c[0] === 'erro') return { ok: false, erro: (ERROS_INSTALAR as readonly string[]).includes(c[1] ?? '') ? (c[1] as ErroInstalar) : 'falhou' };
  return null;
}

// ======================================================================================
// o Writer OS se atualiza (docs/ATUALIZACOES.md §4): o que o ekfrase-atualizar.sh responde (linhas com TAB)
// ======================================================================================

/** As duas cópias do sistema na EKFR-BOOT: `live` (A) e `live-b` (B). */
export type LadoOS = 'live' | 'live-b';

export interface EstadoBoot {
  /** A cópia que ligou agora e a versão dela. */
  lado: LadoOS;
  versao: string;
  /** A cópia que vale (confirmada). */
  atual: LadoOS;
  reserva: { lado: LadoOS; versao: string } | null;
  /** Uma nova que espera ligar (aplicada; ou ligada e ainda não confirmada). */
  novo: { lado: LadoOS; versao: string; tentativas: number } | null;
  /** A última que não ligou: o GRUB voltou para a de antes. */
  falhou: { lado: LadoOS; versao: string } | null;
  /** Só o app (§8, U3): o que está no lugar, o que espera a vez e o último que não abriu. */
  app?: EstadoApp;
}

export interface EstadoApp {
  /** A versão do pacote do app no lugar; `null` = o app da imagem. */
  versao: string | null;
  situacao: 'tentando' | 'confirmado' | 'imagem';
  novo: string | null;
  falhou: string | null;
}

export type PassoAtualizar = 'copiar' | 'conferir' | 'grub';
export type ErroAplicar = 'pendente' | 'versao' | 'arquivos' | 'lacre' | 'sem-espaco' | 'conferir' | 'copia' | 'grub' | 'grubenv' | 'medio' | 'ocupado' | 'pedido' | 'base' | 'estado' | 'falhou';
const ERROS_APLICAR: readonly ErroAplicar[] = ['pendente', 'versao', 'arquivos', 'lacre', 'sem-espaco', 'conferir', 'copia', 'grub', 'grubenv', 'medio', 'ocupado', 'pedido', 'base', 'estado', 'falhou'];
const ehLado = (s: string | undefined): s is LadoOS => s === 'live' || s === 'live-b';

/** Lê a resposta do `estado` (`null` se ela não chegou ao `fim`). */
export function lerEstadoBoot(texto: string): EstadoBoot | null {
  const e: EstadoBoot = { lado: 'live', versao: '?', atual: 'live', reserva: null, novo: null, falhou: null };
  let fim = false;
  for (const linha of texto.split('\n')) {
    const c = linha.replace(/\r$/, '').split('\t');
    if (c[0] === 'lado' && ehLado(c[1])) {
      e.lado = c[1];
      e.versao = c[2] || '?';
    } else if (c[0] === 'atual' && ehLado(c[1])) e.atual = c[1];
    else if (c[0] === 'reserva' && ehLado(c[1])) e.reserva = { lado: c[1], versao: c[2] || '?' };
    else if (c[0] === 'novo' && ehLado(c[1])) e.novo = { lado: c[1], versao: c[2] || '?', tentativas: numero(c[3]) };
    else if (c[0] === 'falhou' && ehLado(c[1])) e.falhou = { lado: c[1], versao: c[2] || '?' };
    else if (c[0] === 'app') {
      const app = e.app ?? { versao: null, situacao: 'imagem', novo: null, falhou: null };
      if ((c[2] === 'tentando' || c[2] === 'confirmado') && VERSAO_DO_PEDIDO.test(c[1] ?? '')) e.app = { ...app, versao: c[1]!, situacao: c[2] };
      else e.app = { ...app, versao: null, situacao: 'imagem' };
    } else if ((c[0] === 'app-novo' || c[0] === 'app-falhou') && VERSAO_DO_PEDIDO.test(c[1] ?? '')) {
      const app = e.app ?? { versao: null, situacao: 'imagem', novo: null, falhou: null };
      e.app = c[0] === 'app-novo' ? { ...app, novo: c[1]! } : { ...app, falhou: c[1]! };
    } else if (c[0] === 'fim') fim = true;
  }
  return fim ? e : null;
}

/** Uma linha do `aplicar`: o passo, o fim (`ok`) ou o erro. */
export function lerLinhaAplicar(linha: string): { passo: PassoAtualizar; feito: number; total: number } | { ok: true } | { ok: false; erro: ErroAplicar } | null {
  const c = linha.replace(/\r$/, '').split('\t');
  if (c[0] === 'passo' && (c[1] === 'copiar' || c[1] === 'conferir' || c[1] === 'grub')) return { passo: c[1], feito: numero(c[2]), total: numero(c[3]) };
  if (c[0] === 'ok') return { ok: true };
  if (c[0] === 'erro') return { ok: false, erro: (ERROS_APLICAR as readonly string[]).includes(c[1] ?? '') ? (c[1] as ErroAplicar) : 'falhou' };
  return null;
}

/** O nome da chave da passagem no chaveiro do kernel (`guardarPassagem`). */
export const CHAVE_DA_PASSAGEM = 'ekfrase-reabrir';

/** A versão no pedido do `aplicar` (a mesma expressão do `ekfrase-atualizar.sh`). */
export const VERSAO_DO_PEDIDO = /^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}(-teste\.[0-9]{1,6})?$/;

/** Conversa com um serviço do sistema (instalar, atualizar): manda uma linha e entrega cada linha da resposta até ele fechar. */
function pedirAoInstalador(sock: string, pedido: string, aoLer: (linha: string) => void, tempo: number): Promise<boolean> {
  return new Promise((ok) => {
    let resto = '';
    let feito = false;
    const c = connect(sock, () => c.write(`${pedido}\n`));
    const acabar = (r: boolean) => {
      if (feito) return;
      feito = true;
      clearTimeout(relogio);
      c.destroy();
      ok(r);
    };
    const relogio = setTimeout(() => acabar(false), tempo);
    c.setEncoding('utf8');
    c.on('data', (parte: string) => {
      resto += parte;
      let i: number;
      while ((i = resto.indexOf('\n')) >= 0) {
        aoLer(resto.slice(0, i));
        resto = resto.slice(i + 1);
      }
    });
    c.on('end', () => {
      if (resto) aoLer(resto);
      acabar(true);
    });
    c.on('error', () => acabar(false));
  });
}

// ======================================================================================
// o Linux de verdade
// ======================================================================================

interface Saida {
  ok: boolean;
  out: string;
  err: string;
}

/**
 * Como `rodar`, com a entrada (o stdin) dada e o ambiente LIMPO (só o `PATH` do sistema e `LC_ALL=C`): é o do
 * openconnect (que o Debian põe em `/usr/sbin`), que recebe a senha por aqui e nunca na linha de comando.
 */
function rodarComEntrada(programa: string, args: string[], entrada: string, tempo: number): Promise<Saida> {
  return new Promise((ok) => {
    const filho = execFile(programa, args, { timeout: tempo, maxBuffer: 1024 * 1024, env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LC_ALL: 'C' } }, (erro, out, err) => {
      ok({ ok: !erro, out: String(out ?? ''), err: String(err ?? '') });
    });
    filho.stdin?.on('error', () => undefined);
    filho.stdin?.end(entrada);
  });
}

function rodar(programa: string, args: string[], tempo = 20000): Promise<Saida> {
  return new Promise((ok) => {
    execFile(programa, args, { timeout: tempo, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, LC_ALL: 'C' } }, (erro, out, err) => {
      ok({ ok: !erro, out: String(out ?? ''), err: String(err ?? '') });
    });
  });
}

/** O cabo a partir das placas (`[dispositivo, estado]` do `nmcli device status`): sem placa = `null`. */
export function estadoDoCabo(placas: [string, string][]): Cabo | null {
  if (!placas.length) return null;
  return {
    conectado: placas.some(([, e]) => e.startsWith('connected')),
    // `unavailable` = sem cabo (ou o dispositivo desligado): o resto é "plugado"
    plugado: placas.some(([, e]) => e !== 'unavailable' && e !== 'unmanaged'),
  };
}

/** Uma linha do `nmcli -t` (os `:` dentro dos campos vêm como `\:`). */
export function camposNmcli(linha: string): string[] {
  const saida: string[] = [];
  let atual = '';
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (c === '\\' && i + 1 < linha.length) {
      atual += linha[++i];
    } else if (c === ':') {
      saida.push(atual);
      atual = '';
    } else atual += c;
  }
  saida.push(atual);
  return saida;
}

export interface NoLsblk {
  name: string;
  path: string;
  type: string;
  tran?: string | null;
  size: number | string;
  label?: string | null;
  partlabel?: string | null;
  fstype?: string | null;
  mountpoint?: string | null;
  model?: string | null;
  vendor?: string | null;
  children?: NoLsblk[];
}

const SISTEMAS_DE_ARQUIVOS = new Set(['vfat', 'exfat', 'ntfs', 'ext4', 'ext3', 'ext2']);

/** As partições (ou o disco inteiro, sem tabela) de um nó do `lsblk` que dá para montar. */
function montaveis(disco: NoLsblk): NoLsblk[] {
  const filhos = disco.children ?? [];
  if (!filhos.length) return disco.fstype && SISTEMAS_DE_ARQUIVOS.has(disco.fstype) ? [disco] : [];
  return filhos.filter((p) => p.fstype && SISTEMAS_DE_ARQUIVOS.has(p.fstype));
}

/** O disco de onde o Writer OS ligou (não basta ser UM Writer OS: o pendrive dele num computador instalado é um disco comum). */
const ehODaqui = (disco: NoLsblk): boolean => [disco, ...(disco.children ?? [])].some((p) => p.mountpoint === '/run/live/medium' || p.mountpoint === '/dados');

const ehBoot = (disco: NoLsblk): boolean => [disco, ...(disco.children ?? [])].some((p) => p.partlabel === 'EKFRASE-BOOT' || p.mountpoint === '/run/live/medium');

/** `inputN::numlock` e `inputN::capslock` de uma pasta de luzes: ligada se algum teclado a tem acesa; `null` sem nenhuma. */
export function lerLuzes(pasta: string): { num: boolean | null; caps: boolean | null } {
  const r: { num: boolean | null; caps: boolean | null } = { num: null, caps: null };
  let nomes: string[] = [];
  try {
    nomes = readdirSync(pasta);
  } catch {
    return r;
  }
  for (const n of nomes) {
    const qual = /numlock$/.test(n) ? 'num' : /capslock$/.test(n) ? 'caps' : null;
    if (!qual) continue;
    try {
      r[qual] = (r[qual] ?? false) || Number(readFileSync(join(pasta, n, 'brightness'), 'utf8')) > 0;
    } catch {
      // o teclado saiu
    }
  }
  return r;
}

/** Os discos USB em que dá para guardar algo, da árvore do `lsblk` (§6.1b: pelo barramento, não por "removível"). */
export function discosUSB(arvore: readonly NoLsblk[]): DiscoUSB[] {
  const saida: DiscoUSB[] = [];
  for (const d of arvore) {
    // o disco de onde ligou fica de fora (a partição de dados é dele)
    if (d.tran !== 'usb' || ehODaqui(d)) continue;
    const nome = [d.vendor, d.model].map((s) => (s ?? '').trim()).filter(Boolean).join(' ');
    for (const p of montaveis(d)) {
      // a partição do sistema de outro Writer OS não é lugar de guardar nada
      if (p.partlabel === 'EKFRASE-BOOT') continue;
      saida.push({ id: p.path, nome, rotulo: (p.label ?? '').trim(), tamanho: Number(p.size) || 0, montado: p.mountpoint ?? null, temWriter: temWriter(p.mountpoint ?? null) });
    }
  }
  return saida;
}

export class SistemaLinux implements Sistema {
  readonly simulado = false;
  readonly caminhos: Caminhos;

  constructor(teste: boolean) {
    this.caminhos = { run: '/run/ekfrase', dados: '/dados', ram: '/run/ekfrase/ram', teste: teste ? '/run/ekfrase/teste' : null };
  }

  private async conexoesWifi(): Promise<string[]> {
    const r = await rodar('nmcli', ['-t', '-f', 'NAME,TYPE', 'connection', 'show']);
    return r.out
      .split('\n')
      .map(camposNmcli)
      .filter((c) => c[1] === '802-11-wireless')
      .map((c) => c[0] ?? '');
  }

  async redes(): Promise<RedeWifi[]> {
    const [lista, conhecidas] = await Promise.all([rodar('nmcli', ['-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY', 'device', 'wifi', 'list', '--rescan', 'auto']), this.conexoesWifi()]);
    const porNome = new Map<string, RedeWifi>();
    for (const linha of lista.out.split('\n')) {
      const [uso, ssid, sinal, seg] = camposNmcli(linha);
      if (!ssid) continue;
      const rede: RedeWifi = { ssid, sinal: Number(sinal) || 0, segura: !!seg && seg !== '--', conhecida: conhecidas.includes(ssid), conectada: uso === '*' };
      const antes = porNome.get(ssid);
      if (!antes || rede.conectada || (!antes.conectada && rede.sinal > antes.sinal)) porNome.set(ssid, rede);
    }
    return [...porNome.values()].sort((a, b) => Number(b.conectada) - Number(a.conectada) || b.sinal - a.sinal);
  }

  private async adicionar(ssid: string, senha: string | null): Promise<boolean> {
    const args = ['connection', 'add', 'type', 'wifi', 'con-name', ssid, 'ssid', ssid, 'connection.permissions', 'user:writer', 'connection.autoconnect', 'yes'];
    if (senha) args.push('wifi-sec.key-mgmt', 'wpa-psk', 'wifi-sec.psk', senha);
    return (await rodar('nmcli', args)).ok;
  }

  async conectar(ssid: string, senha: string | null): Promise<RespostaSistema> {
    const conhecidas = await this.conexoesWifi();
    if (senha !== null || !conhecidas.includes(ssid)) {
      if (conhecidas.includes(ssid)) await rodar('nmcli', ['connection', 'delete', 'id', ssid]);
      if (!(await this.adicionar(ssid, senha))) return { ok: false, erro: 'negado' };
    }
    const r = await rodar('nmcli', ['--wait', '40', 'connection', 'up', 'id', ssid], 50000);
    if (r.ok) return { ok: true };
    if (senha !== null) await rodar('nmcli', ['connection', 'delete', 'id', ssid]);
    return { ok: false, erro: /secret|password|802-1x|psk/i.test(r.err) ? 'senha' : 'falhou' };
  }

  async lembrarRede(ssid: string, senha: string | null): Promise<void> {
    if (!(await this.conexoesWifi()).includes(ssid)) await this.adicionar(ssid, senha);
  }

  async esquecer(ssid: string): Promise<void> {
    await rodar('nmcli', ['connection', 'delete', 'id', ssid]);
  }

  /** As placas de rede por cabo que o NetworkManager vê: `[dispositivo, estado]`. */
  private async placasDeCabo(): Promise<[string, string][]> {
    const r = await rodar('nmcli', ['-t', '-f', 'DEVICE,TYPE,STATE', 'device', 'status']);
    return r.out
      .split(String.fromCharCode(10))
      .map(camposNmcli)
      .filter((c) => c[1] === 'ethernet' && !!c[0])
      .map((c) => [c[0] ?? '', c[2] ?? ''] as [string, string]);
  }

  async cabo(): Promise<Cabo | null> {
    return estadoDoCabo(await this.placasDeCabo());
  }

  async conectarCabo(): Promise<RespostaSistema> {
    const placas = await this.placasDeCabo();
    const alvo = placas.find(([, e]) => e !== 'unavailable') ?? placas[0];
    if (!alvo) return { ok: false, erro: 'falhou' };
    const r = await rodar('nmcli', ['--wait', '30', 'device', 'connect', alvo[0]], 40000);
    return r.ok ? { ok: true } : { ok: false, erro: /not available|no carrier|unavailable/i.test(r.err) ? 'falhou' : 'negado' };
  }

  async conectividade(conferir = true): Promise<Conectividade> {
    // "check" pede ao NetworkManager uma conferência AGORA (o polkit: network-control, que o writer já tem)
    const r = await rodar('nmcli', ['networking', 'connectivity', ...(conferir ? ['check'] : [])], 15000);
    return r.ok ? lerConectividade(r.out) : 'desconhecida';
  }

  enderecoDoTeste(): string | null {
    try {
      const conf = readFileSync('/etc/NetworkManager/conf.d/20-ekfrase-conectividade.conf', 'utf8');
      const uri = /^uri=(http:\/\/\S+)$/m.exec(conf)?.[1];
      if (uri) return uri;
    } catch {
      // sem o arquivo: o mesmo endereço da imagem
    }
    return 'http://network-test.debian.org/nm';
  }

  async vpns(): Promise<VpnDoSistema[]> {
    const saida = (await rodar('nmcli', ['-t', '-f', 'NAME,TYPE,STATE', 'connection', 'show'])).out;
    const servicos = new Map<string, string>();
    for (const nome of nomesVpnPlugin(saida)) {
      const r = await rodar('nmcli', ['-g', 'vpn.service-type', 'connection', 'show', 'id', nome]);
      if (r.ok) servicos.set(nome, camposNmcli(r.out.trim())[0] ?? '');
    }
    return lerVpnsNmcli(saida, servicos);
  }

  async criarVpnEmpresa(nome: string, protocolo: ProtocoloVpn, servidor: string): Promise<{ ok: true } | { ok: false; erro: ErroVpn }> {
    let resposta: string | null = null;
    await pedirAoInstalador(join(this.caminhos.run, 'vpn.sock'), `criar openconnect ${nome} ${protocolo} ${servidor}`, (l) => (resposta ??= l), 30000);
    return resposta === null ? { ok: false, erro: 'falhou' } : lerRespostaVpn(resposta);
  }

  ultimaSaidaVpn = '';

  async ligarVpnEmpresa(nome: string, d: LigarVpnEmpresa): Promise<{ ok: true } | { ok: false; erro: ErroOpenconnect; impressao?: string }> {
    // 1. autenticar, como writer: sem túnel, sem root, sem shell. A senha (e o código) só pelo stdin. Sem código,
    // `--non-inter`: o servidor que pede mais um campo faz o openconnect sair em vez de esperar (= segundo-fator).
    // SEM `--no-external-auth` (a prova de 26/11): com ele, o openconnect 9.12 devolve o cookie sem a chave STRAP e o
    // túnel chega ao servidor sem cookie ("no cookie found"). O servidor que só aceita o navegador (SSO) falha sozinho
    // (o Writer OS não tem navegador) e cai em `sso`.
    const args = [
      '--authenticate', `--protocol=${d.protocolo}`, `--user=${d.usuario}`, '--passwd-on-stdin',
      ...(d.codigo ? [] : ['--non-inter']), ...(d.pin ? ['--servercert', d.pin] : []), '--', d.servidor,
    ];
    const a = await rodarComEntrada('openconnect', args, `${d.senha}\n${d.codigo ? `${d.codigo}\n` : ''}`, 60000);
    this.ultimaSaidaVpn = a.err.slice(-4000);
    const aut = lerAutenticacao(a.out);
    if (!aut) return { ok: false, ...erroDoOpenconnect(a.err, !!d.codigo) };
    // só para o relato do teste: o que veio (o tamanho do cookie, nunca o valor)
    this.ultimaSaidaVpn += `\nautenticou: cookie ${aut.cookie.length} gateway ${aut.gateway} gwcert ${aut.gwcert.slice(0, 16)}… resolve ${aut.resolve ?? '-'}`;
    // 2. o túnel, pelo NetworkManager (root): os segredos pelo passwd-file, só do writer, na memória, apagado logo
    const arquivo = join(this.caminhos.ram, `.vpn-${randomBytes(8).toString('hex')}`);
    const linhas = [`vpn.secrets.cookie:${aut.cookie}`, `vpn.secrets.gateway:${aut.gateway}`, `vpn.secrets.gwcert:${aut.gwcert}`];
    if (aut.resolve) linhas.push(`vpn.secrets.resolve:${aut.resolve}`);
    try {
      writeFileSync(arquivo, `${linhas.join('\n')}\n`, { mode: 0o600, flag: 'wx' });
      const r = await rodar('nmcli', ['--wait', '40', 'connection', 'up', 'id', nome, 'passwd-file', arquivo], 50000);
      this.ultimaSaidaVpn += `\nnmcli: ${r.err.slice(-1000)} ${r.out.slice(-300)}`;
      return r.ok ? { ok: true } : { ok: false, erro: 'falhou' };
    } finally {
      rmSync(arquivo, { force: true });
    }
  }

  async importarVpn(tipo: TipoVpn, nome: string, texto: string): Promise<{ ok: true } | { ok: false; erro: ErroVpn }> {
    let resposta: string | null = null;
    const b64 = Buffer.from(texto, 'utf8').toString('base64');
    await pedirAoInstalador(join(this.caminhos.run, 'vpn.sock'), `importar ${tipo} ${nome} ${b64}`, (l) => (resposta ??= l), 60000);
    return resposta === null ? { ok: false, erro: 'falhou' } : lerRespostaVpn(resposta);
  }

  async ligarVpn(nome: string, usuario: string | null, senha: string | null): Promise<RespostaSistema> {
    if (usuario !== null) {
      // o usuário fica na conexão; a senha, NUNCA (password-flags=2: o NetworkManager pede a cada vez, e o nmcli dá)
      const m = await rodar('nmcli', ['connection', 'modify', 'id', nome, '+vpn.data', `username=${usuario}`, '+vpn.data', 'password-flags=2']);
      if (!m.ok) return { ok: false, erro: 'negado' };
    }
    let arquivo: string | null = null;
    if (senha !== null) {
      // o `passwd-file` do nmcli, só do writer, na memória, apagado logo depois
      arquivo = join(this.caminhos.ram, `.vpn-${randomBytes(8).toString('hex')}`);
      writeFileSync(arquivo, `vpn.secrets.password:${senha}\n`, { mode: 0o600, flag: 'wx' });
    }
    try {
      const r = await rodar('nmcli', ['--wait', '40', 'connection', 'up', 'id', nome, ...(arquivo ? ['passwd-file', arquivo] : [])], 50000);
      if (r.ok) return { ok: true };
      return { ok: false, erro: /secret|password|auth/i.test(r.err) ? 'senha' : 'falhou' };
    } finally {
      if (arquivo) rmSync(arquivo, { force: true });
    }
  }

  async desligarVpn(nome: string): Promise<boolean> {
    return (await rodar('nmcli', ['connection', 'down', 'id', nome], 30000)).ok;
  }

  async esquecerVpn(nome: string): Promise<void> {
    await rodar('nmcli', ['connection', 'delete', 'id', nome]);
  }

  async donoDaConexao(nome: string): Promise<string | null> {
    const r = await rodar('nmcli', ['-g', 'connection.permissions', 'connection', 'show', 'id', nome]);
    // o `-g` escapa os `:` do valor (`user\:writer`, visto no QEMU em 26/11): o mesmo leitor do `-t`
    return r.ok ? (camposNmcli(r.out.trim())[0] ?? '') : null;
  }

  async bateria(): Promise<Bateria | null> {
    const base = '/sys/class/power_supply';
    try {
      for (const n of readdirSync(base)) {
        const ler = (f: string) => readFileSync(join(base, n, f), 'utf8').trim();
        if (ler('type') !== 'Battery') continue;
        return { nivel: Math.max(0, Math.min(100, Number(ler('capacity')) || 0)), carregando: ler('status') === 'Charging' };
      }
    } catch {
      // sem bateria (computador de mesa, máquina virtual)
    }
    return null;
  }

  async brilho(passo?: number): Promise<number | null> {
    const base = '/sys/class/backlight';
    let dispositivo: string | undefined;
    try {
      dispositivo = escolherLuz(
        readdirSync(base).map((nome) => {
          let tipo = '';
          try {
            tipo = readFileSync(join(base, nome, 'type'), 'utf8').trim();
          } catch {
            // sem o tipo: fica por último
          }
          return { nome, tipo };
        }),
      );
    } catch {
      return null;
    }
    if (!dispositivo) return null;
    const ler = (f: string) => Number(readFileSync(join(base, dispositivo, f), 'utf8').trim());
    const max = ler('max_brightness');
    if (!max) return null;
    let atual = ler('brightness');
    if (passo) {
      // nunca apaga a tela de vez (5% no mínimo)
      const novo = Math.round(Math.max(max * 0.05, Math.min(max, atual + (passo / 100) * max)));
      const r = await rodar('busctl', ['call', 'org.freedesktop.login1', '/org/freedesktop/login1/session/auto', 'org.freedesktop.login1.Session', 'SetBrightness', 'ssu', 'backlight', dispositivo, String(novo)]);
      if (r.ok) atual = novo;
    }
    return Math.round((atual / max) * 100);
  }

  async usarFuso(id: string): Promise<boolean> {
    return (await rodar('timedatectl', ['set-timezone', id])).ok;
  }

  private async arvore(): Promise<NoLsblk[]> {
    const r = await rodar('lsblk', ['-J', '-b', '-o', 'NAME,PATH,TYPE,TRAN,SIZE,LABEL,PARTLABEL,FSTYPE,MOUNTPOINT,MODEL,VENDOR']);
    try {
      return ((JSON.parse(r.out) as { blockdevices?: NoLsblk[] }).blockdevices ?? []).filter((d) => d.type === 'disk');
    } catch {
      return [];
    }
  }

  async discos(): Promise<DiscoUSB[]> {
    return discosUSB(await this.arvore());
  }

  async montar(id: string): Promise<string | null> {
    const d = (await this.discos()).find((x) => x.id === id);
    if (!d) return null;
    if (d.montado) return d.montado;
    await rodar('udisksctl', ['mount', '-b', id, '--no-user-interaction']);
    return (await this.discos()).find((x) => x.id === id)?.montado ?? null;
  }

  async ejetar(id: string): Promise<RespostaSistema> {
    const arv = await this.arvore();
    const disco = arv.find((d) => d.tran === 'usb' && !ehODaqui(d) && montaveis(d).some((p) => p.path === id));
    if (!disco) return { ok: false, erro: 'negado' };
    await rodar('sync', []);
    for (const p of montaveis(disco)) {
      if (p.mountpoint && !(await rodar('udisksctl', ['unmount', '-b', p.path, '--no-user-interaction'])).ok) return { ok: false, erro: 'falhou' };
    }
    // desligar o disco (o HD para de girar); se não der, já está desmontado e pode tirar
    await rodar('udisksctl', ['power-off', '-b', disco.path, '--no-user-interaction']);
    return { ok: true };
  }

  async montarInterno(): Promise<'negado' | 'montou' | 'sem-disco'> {
    const internos = (await this.arvore()).filter((d) => d.tran !== 'usb' && !ehBoot(d)).flatMap(montaveis);
    if (!internos.length) return 'sem-disco';
    for (const p of internos) {
      if ((await rodar('udisksctl', ['mount', '-b', p.path, '--no-user-interaction'])).ok) {
        await rodar('udisksctl', ['unmount', '-b', p.path, '--no-user-interaction']);
        return 'montou';
      }
    }
    return 'negado';
  }

  async consultarInstalacao(): Promise<InfoInstalacao | null> {
    let texto = '';
    const ok = await pedirAoInstalador(join(this.caminhos.run, 'instalar.sock'), 'consultar', (l) => (texto += `${l}\n`), 30000);
    return ok ? lerConsulta(texto) : null;
  }

  async instalar(disco: string, levar: boolean, aoPasso: (passo: PassoInstalar, feito: number, total: number) => void, apagar?: number): Promise<{ ok: true } | { ok: false; erro: ErroInstalar }> {
    if (!/^(nvme[0-9]+n[0-9]+|sd[a-z]+|vd[a-z]+|mmcblk[0-9]+)$/.test(disco)) return { ok: false, erro: 'disco' };
    if (apagar !== undefined && !(Number.isSafeInteger(apagar) && apagar > 0)) return { ok: false, erro: 'disco' };
    let fim: { ok: true } | { ok: false; erro: ErroInstalar } = { ok: false, erro: 'falhou' };
    const como = levar ? 'levar' : 'nao-levar';
    // a cópia e a conferência levam minutos num pendrive USB 2; 30 min é o limite de quem esperaria
    await pedirAoInstalador(
      join(this.caminhos.run, 'instalar.sock'),
      apagar === undefined ? `instalar ${disco} ${como}` : `apagar-tudo ${disco} ${apagar} ${como}`,
      (l) => {
        const r = lerLinhaInstalar(l);
        if (!r) return;
        if ('passo' in r) aoPasso(r.passo, r.feito, r.total);
        else fim = r;
      },
      30 * 60 * 1000,
    );
    return fim;
  }

  async estadoBoot(): Promise<EstadoBoot | null> {
    let texto = '';
    const ok = await pedirAoInstalador(join(this.caminhos.run, 'atualizar.sock'), 'estado', (l) => (texto += `${l}\n`), 20000);
    return ok ? lerEstadoBoot(texto) : null;
  }

  async aplicarAtualizacao(versao: string, aoPasso: (passo: PassoAtualizar, feito: number, total: number) => void): Promise<{ ok: true } | { ok: false; erro: ErroAplicar }> {
    if (!VERSAO_DO_PEDIDO.test(versao)) return { ok: false, erro: 'pedido' };
    let fim: { ok: true } | { ok: false; erro: ErroAplicar } = { ok: false, erro: 'falhou' };
    // ~560 MB do pendrive para o pendrive (num USB 2, minutos)
    await pedirAoInstalador(
      join(this.caminhos.run, 'atualizar.sock'),
      `aplicar ${versao}`,
      (l) => {
        const r = lerLinhaAplicar(l);
        if (!r) return;
        if ('passo' in r) aoPasso(r.passo, r.feito, r.total);
        else fim = r;
      },
      30 * 60 * 1000,
    );
    return fim;
  }

  async confirmarBoot(): Promise<boolean> {
    let ok = false;
    await pedirAoInstalador(join(this.caminhos.run, 'atualizar.sock'), 'confirmar', (l) => (ok ||= l.replace(/\r$/, '') === 'ok'), 40000);
    return ok;
  }

  base(): string | null {
    try {
      const b = readFileSync('/etc/ekfrase/base', 'utf8').trim();
      return /^[0-9a-f]{64}$/.test(b) ? b : null;
    } catch {
      return null;
    }
  }

  async aplicarApp(versao: string, aoPasso: (passo: PassoAtualizar, feito: number, total: number) => void): Promise<{ ok: true } | { ok: false; erro: ErroAplicar }> {
    if (!VERSAO_DO_PEDIDO.test(versao)) return { ok: false, erro: 'pedido' };
    let fim: { ok: true } | { ok: false; erro: ErroAplicar } = { ok: false, erro: 'falhou' };
    await pedirAoInstalador(
      join(this.caminhos.run, 'atualizar.sock'),
      `aplicar-app ${versao}`,
      (l) => {
        const r = lerLinhaAplicar(l);
        if (!r) return;
        if ('passo' in r) aoPasso(r.passo, r.feito, r.total);
        else fim = r;
      },
      5 * 60 * 1000,
    );
    return fim;
  }

  async confirmarApp(): Promise<boolean> {
    let ok = false;
    await pedirAoInstalador(join(this.caminhos.run, 'atualizar.sock'), 'confirmar-app', (l) => (ok ||= l.replace(/\r$/, '') === 'ok'), 40000);
    return ok;
  }

  // a passagem: uma chave `user` no chaveiro da SESSÃO (o do ekfrase-sessao.service, que o Cage e as duas cascas herdam),
  // só para quem a possui (0x3f000000: nem o próprio usuário a lê por fora da sessão) e que some sozinha em 60 s. Os
  // renderers do Chromium não chegam a ela (o seccomp deles barra o keyctl). Nunca vai a arquivo.
  async guardarPassagem(dados: string): Promise<boolean> {
    const r = await rodarComEntrada('keyctl', ['padd', 'user', CHAVE_DA_PASSAGEM, '@s'], dados, 5000);
    const id = r.out.trim();
    if (!r.ok || !/^[0-9]{1,12}$/.test(id)) return false;
    const p = await rodar('keyctl', ['setperm', id, '0x3f000000'], 5000);
    const t = await rodar('keyctl', ['timeout', id, '60'], 5000);
    if (p.ok && t.ok) return true;
    await rodar('keyctl', ['revoke', id], 5000);
    return false;
  }

  async tirarPassagem(): Promise<string | null> {
    const s = await rodar('keyctl', ['search', '@s', 'user', CHAVE_DA_PASSAGEM], 5000);
    const id = s.out.trim();
    if (!s.ok || !/^[0-9]{1,12}$/.test(id)) return null;
    const r = await rodar('keyctl', ['pipe', id], 5000);
    await rodar('keyctl', ['revoke', id], 5000);
    await rodar('keyctl', ['unlink', id, '@s'], 5000);
    return r.ok && r.out ? r.out : null;
  }

  pedirReabrir(): void {
    try {
      writeFileSync(join(this.caminhos.run, 'sessao', 'reabrir'), '');
    } catch {
      // sem a pasta da sessão, vale o código de saída
    }
  }

  canal(): 'estavel' | 'teste' {
    try {
      return readFileSync('/etc/ekfrase/canal', 'utf8').trim() === 'teste' ? 'teste' : 'estavel';
    } catch {
      return 'estavel';
    }
  }

  private async logind(metodo: 'PowerOff' | 'Reboot'): Promise<void> {
    await rodar('sync', []);
    await rodar('busctl', ['call', 'org.freedesktop.login1', '/org/freedesktop/login1', 'org.freedesktop.login1.Manager', metodo, 'b', 'false']);
  }

  desligar(): Promise<void> {
    return this.logind('PowerOff');
  }

  reiniciar(): Promise<void> {
    return this.logind('Reboot');
  }

  versao(): string {
    try {
      return readFileSync('/etc/ekfrase/versao', 'utf8').trim();
    } catch {
      return '?';
    }
  }

  kernel(): string {
    return release();
  }

  luzesDoTeclado(): { num: boolean | null; caps: boolean | null } {
    return lerLuzes('/sys/class/leds');
  }

  fabricante(): string {
    try {
      return readFileSync('/sys/class/dmi/id/sys_vendor', 'utf8').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80);
    } catch {
      return '';
    }
  }

  secureBoot(): 'ligado' | 'desligado' | 'desconhecido' {
    try {
      const b = readFileSync('/sys/firmware/efi/efivars/SecureBoot-8be4df61-93ca-11d2-aa0d-00e098032b8c');
      return b[4] === 1 ? 'ligado' : 'desligado';
    } catch {
      return 'desconhecido';
    }
  }
}

// ======================================================================================
/**
 * Qual luz de tela usar quando o notebook tem mais de uma em /sys/class/backlight (a do ACPI e a da placa de
 * vídeo, p. ex.): a do firmware, depois a da plataforma, por último a "raw" do driver (a ordem que o kernel
 * recomenda; é a mesma do GNOME e do systemd).
 */
export function escolherLuz(lista: readonly { nome: string; tipo: string }[]): string | undefined {
  const peso = (tipo: string) => {
    const i = ['firmware', 'platform', 'raw'].indexOf(tipo);
    return i < 0 ? 3 : i;
  };
  return [...lista].sort((a, b) => peso(a.tipo) - peso(b.tipo) || a.nome.localeCompare(b.nome))[0]?.nome;
}

// o simulado (testes e prints)
// ======================================================================================

/**
 * Tudo numa pasta (`EKFRASE_CASCA_OS_RAIZ`): `run/`, `dados/` (a partição de dados, se o teste quer
 * uma: `EKFRASE_CASCA_OS_DADOS=pendrive`), `ram/` e `media/OUTRO` (o 2º pendrive). Duas redes
 * (`Casa`, com a senha `senha123`, e `Biblioteca`, aberta), bateria, brilho.
 */
export class SistemaSimulado implements Sistema {
  readonly simulado = true;
  readonly caminhos: Caminhos;
  private readonly raiz: string;
  private conhecidas = new Map<string, string | null>();
  private conectada: string | null = null;
  // como a imagem: a tela começa sempre em 50% (ekfrase-brilho.sh)
  private luz = 50;
  private outroMontado = false;
  /**
   * O disco interno simulado (`EKFRASE_CASCA_OS_INTERNO`): com o Windows e 16 GB livres (o padrão), sem espaço, nenhum
   * disco, já instalado; e os do computador sem Windows (W3f): `vazio` (sem tabela nenhuma) e `linux` (um Linux ocupando
   * o disco todo). `todo` = instalado apagando o disco (o simulado chega nele pelo "Apagar o disco inteiro").
   */
  private interno: 'livre16' | 'sem-espaco' | 'nenhum' | 'instalado' | 'vazio' | 'linux' | 'todo';
  saiu: 'desligar' | 'reiniciar' | null = null;
  /** Para os testes: o último pedido de instalar (`apagar` = os bytes do disco, no "Apagar o disco inteiro"). */
  instalou: { disco: string; levar: boolean; apagar?: number } | null = null;

  constructor(raiz: string, teste: boolean) {
    this.raiz = raiz;
    const i = process.env['EKFRASE_CASCA_OS_INTERNO'];
    this.interno = i === 'sem-espaco' || i === 'nenhum' || i === 'instalado' || i === 'vazio' || i === 'linux' ? i : 'livre16';
    this.caminhos = { run: join(raiz, 'run'), dados: join(raiz, 'dados'), ram: join(raiz, 'ram'), teste: teste ? join(raiz, 'run', 'teste') : null };
    for (const c of [this.caminhos.run, this.caminhos.ram]) mkdirSync(c, { recursive: true });
  }

  async redes(): Promise<RedeWifi[]> {
    return [
      { ssid: 'Casa', sinal: 82, segura: true, conhecida: this.conhecidas.has('Casa'), conectada: this.conectada === 'Casa' },
      { ssid: 'Biblioteca', sinal: 54, segura: false, conhecida: this.conhecidas.has('Biblioteca'), conectada: this.conectada === 'Biblioteca' },
    ];
  }

  async conectar(ssid: string, senha: string | null): Promise<RespostaSistema> {
    if (ssid === 'Casa' && (senha ?? this.conhecidas.get('Casa')) !== 'senha123') return { ok: false, erro: 'senha' };
    if (ssid !== 'Casa' && ssid !== 'Biblioteca') return { ok: false, erro: 'falhou' };
    this.conhecidas.set(ssid, senha ?? this.conhecidas.get(ssid) ?? null);
    this.conectada = ssid;
    return { ok: true };
  }

  async lembrarRede(ssid: string, senha: string | null): Promise<void> {
    this.conhecidas.set(ssid, senha);
  }

  /** O cabo simulado (`EKFRASE_CASCA_OS_CABO`): `nenhum` (sem placa; o padrão), `solto` (sem cabo plugado) ou `ligado`. */
  private caboSimulado: 'nenhum' | 'solto' | 'plugado' | 'ligado' = process.env['EKFRASE_CASCA_OS_CABO'] === 'ligado' ? 'ligado' : process.env['EKFRASE_CASCA_OS_CABO'] === 'plugado' ? 'plugado' : process.env['EKFRASE_CASCA_OS_CABO'] === 'solto' ? 'solto' : 'nenhum';

  async cabo(): Promise<Cabo | null> {
    if (this.caboSimulado === 'nenhum') return null;
    return { conectado: this.caboSimulado === 'ligado', plugado: this.caboSimulado !== 'solto' };
  }

  async conectarCabo(): Promise<RespostaSistema> {
    if (this.caboSimulado === 'plugado' || this.caboSimulado === 'ligado') {
      this.caboSimulado = 'ligado';
      return { ok: true };
    }
    return { ok: false, erro: 'falhou' };
  }

  async esquecer(ssid: string): Promise<void> {
    this.conhecidas.delete(ssid);
    if (this.conectada === ssid) this.conectada = null;
  }

  /**
   * O portal simulado (`EKFRASE_CASCA_OS_PORTAL=<base>`): a conectividade busca `<base>/nm` SEM seguir redirecionamento
   * (o cabeçalho `X-NetworkManager-Status: online` = internet; outra resposta = portal; nada = sem). Sem a variável,
   * conectado = internet.
   */
  private readonly basePortal = (process.env['EKFRASE_CASCA_OS_PORTAL'] ?? '').replace(/\/+$/, '') || null;

  async conectividade(): Promise<Conectividade> {
    if (this.conectada === null && this.caboSimulado !== 'ligado') return 'sem';
    if (!this.basePortal) return 'internet';
    try {
      const r = await fetch(`${this.basePortal}/nm`, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
      return r.headers.get('x-networkmanager-status') === 'online' ? 'internet' : 'portal';
    } catch {
      return 'sem';
    }
  }

  enderecoDoTeste(): string | null {
    return this.basePortal ? `${this.basePortal}/nm` : null;
  }

  /**
   * As VPNs simuladas: o arquivo passa pelo MESMO filtro (como o `ekfrase-vpn.sh` faria); o OpenVPN que pede usuário e
   * senha só liga com a senha `vpn123`. Uma ligada por vez (o NetworkManager também troca a rota).
   */
  private vpnsSim = new Map<string, { tipo: TipoVpn | 'openconnect'; ligada: boolean; pedeSenha: boolean }>();

  async vpns(): Promise<VpnDoSistema[]> {
    return [...this.vpnsSim].map(([nome, v]) => ({ nome, tipo: v.tipo, ligada: v.ligada }));
  }

  async importarVpn(tipo: TipoVpn, nome: string, texto: string): Promise<{ ok: true } | { ok: false; erro: ErroVpn }> {
    if (this.vpnsSim.has(nome)) return { ok: false, erro: 'falhou' };
    const f = filtrarVpn(tipo, texto);
    if (!f.ok) return { ok: false, erro: f.erro };
    this.vpnsSim.set(nome, { tipo, ligada: false, pedeSenha: f.pedeSenha });
    return { ok: true };
  }

  async ligarVpn(nome: string, _usuario: string | null, senha: string | null): Promise<RespostaSistema> {
    const v = this.vpnsSim.get(nome);
    if (!v) return { ok: false, erro: 'falhou' };
    if (v.pedeSenha && senha !== 'vpn123') return { ok: false, erro: 'senha' };
    for (const o of this.vpnsSim.values()) o.ligada = false;
    v.ligada = true;
    return { ok: true };
  }

  /**
   * A VPN de empresa simulada (W5a; PLANO §7): o servidor `vpn.exemplo.local` (e `autoassinado.exemplo.local`, que
   * devolve `certificado` até confiar; `sso.exemplo.local` só aceita o navegador), a senha `vpn123`; o usuário `dois`
   * pede o código `123456`. Outro servidor não responde.
   */
  async criarVpnEmpresa(nome: string, _protocolo: ProtocoloVpn, _servidor: string): Promise<{ ok: true } | { ok: false; erro: ErroVpn }> {
    if (this.vpnsSim.has(nome)) return { ok: false, erro: 'falhou' };
    this.vpnsSim.set(nome, { tipo: 'openconnect', ligada: false, pedeSenha: true });
    return { ok: true };
  }

  async ligarVpnEmpresa(nome: string, d: LigarVpnEmpresa): Promise<{ ok: true } | { ok: false; erro: ErroOpenconnect; impressao?: string }> {
    const v = this.vpnsSim.get(nome);
    if (!v) return { ok: false, erro: 'falhou' };
    const host = d.servidor.replace(/[:/].*$/, '').toLowerCase();
    if (host === 'sso.exemplo.local') return { ok: false, erro: 'sso' };
    if (host !== 'vpn.exemplo.local' && host !== 'autoassinado.exemplo.local') return { ok: false, erro: 'servidor' };
    if (host === 'autoassinado.exemplo.local' && d.pin !== IMPRESSAO_SIMULADA) return { ok: false, erro: 'certificado', impressao: IMPRESSAO_SIMULADA };
    if (d.senha !== 'vpn123') return { ok: false, erro: 'senha' };
    if (d.usuario === 'dois' && d.codigo !== '123456') return { ok: false, erro: d.codigo ? 'senha' : 'segundo-fator' };
    for (const o of this.vpnsSim.values()) o.ligada = false;
    v.ligada = true;
    return { ok: true };
  }

  async desligarVpn(nome: string): Promise<boolean> {
    const v = this.vpnsSim.get(nome);
    if (v) v.ligada = false;
    return !!v;
  }

  async esquecerVpn(nome: string): Promise<void> {
    this.vpnsSim.delete(nome);
  }

  async donoDaConexao(nome: string): Promise<string | null> {
    return this.vpnsSim.has(nome) ? 'user:writer' : null;
  }

  async bateria(): Promise<Bateria | null> {
    return { nivel: 72, carregando: false };
  }

  async brilho(passo?: number): Promise<number | null> {
    if (passo) this.luz = Math.max(5, Math.min(100, this.luz + passo));
    return this.luz;
  }

  async usarFuso(): Promise<boolean> {
    return true;
  }

  private get pastaOutro(): string {
    return join(this.raiz, 'media', 'OUTRO');
  }

  async discos(): Promise<DiscoUSB[]> {
    const montado = this.outroMontado ? this.pastaOutro : null;
    return [{ id: '/dev/sdb1', nome: 'Pendrive USB', rotulo: 'OUTRO', tamanho: 16 * 1024 ** 3, montado, temWriter: temWriter(montado) }];
  }

  async montar(id: string): Promise<string | null> {
    if (id !== '/dev/sdb1') return null;
    mkdirSync(this.pastaOutro, { recursive: true });
    this.outroMontado = true;
    return this.pastaOutro;
  }

  async ejetar(id: string): Promise<RespostaSistema> {
    if (id !== '/dev/sdb1') return { ok: false, erro: 'negado' };
    this.outroMontado = false;
    return { ok: true };
  }

  async montarInterno(): Promise<'negado'> {
    return 'negado';
  }

  async consultarInstalacao(): Promise<InfoInstalacao | null> {
    if (this.interno === 'nenhum') return { uefi: true, discos: [] };
    const G = 1024 ** 3;
    const M = 1024 ** 2;
    if (this.interno === 'vazio') return { uefi: true, discos: [{ id: 'sda', modelo: 'Disco Simulado', tamanho: 120 * G, livreInicio: 0, livre: 0, tabela: 'nenhuma', writer: false, partes: [] }] };
    if (this.interno === 'linux' || this.interno === 'todo') {
      const partes =
        this.interno === 'todo'
          ? [
              { inicio: M, tamanho: 1400 * M, fs: 'vfat', nome: 'EKFRASE-BOOT', rotulo: 'EKFR-BOOT' },
              { inicio: 1401 * M, tamanho: 238 * G - 1402 * M, fs: 'exfat', nome: 'EKFRASE-DADOS', rotulo: 'EKFR-DADOS' },
            ]
          : [
              { inicio: M, tamanho: 512 * M, fs: 'vfat', nome: 'EFI System Partition', rotulo: '' },
              { inicio: 513 * M, tamanho: 229 * G, fs: 'ext4', nome: '', rotulo: 'ubuntu' },
              { inicio: 229 * G + 513 * M, tamanho: 8 * G, fs: 'swap', nome: '', rotulo: '' },
            ];
      return { uefi: true, discos: [{ id: 'nvme0n1', modelo: 'SSD Linux Simulado', tamanho: 238 * G, livreInicio: 238 * G - 200 * M, livre: this.interno === 'todo' ? 0 : 100 * M, tabela: 'gpt', writer: this.interno === 'todo', partes }] };
    }
    const partes = [
      { inicio: M, tamanho: 100 * M, fs: 'vfat', nome: 'EFI system partition', rotulo: 'SYSTEM' },
      { inicio: 117 * M, tamanho: 220 * G, fs: 'ntfs', nome: 'Basic data partition', rotulo: 'Windows' },
    ];
    const livre = this.interno === 'livre16' ? 16 * G : this.interno === 'instalado' ? 0 : 200 * M;
    if (this.interno === 'instalado') partes.push({ inicio: 221 * G, tamanho: 1400 * M, fs: 'vfat', nome: 'EKFRASE-BOOT', rotulo: 'EKFR-BOOT' });
    partes.push({ inicio: 238 * G - 800 * M, tamanho: 750 * M, fs: 'ntfs', nome: 'Basic data partition', rotulo: 'Recovery' });
    const disco: DiscoInterno = { id: 'nvme0n1', modelo: 'SSD NVMe simulado', tamanho: 238 * G, livreInicio: 221 * G, livre, tabela: 'gpt', writer: this.interno === 'instalado', partes };
    return { uefi: true, discos: [disco] };
  }

  async instalar(disco: string, levar: boolean, aoPasso: (passo: PassoInstalar, feito: number, total: number) => void, apagar?: number): Promise<{ ok: true } | { ok: false; erro: ErroInstalar }> {
    const d = (await this.consultarInstalacao())?.discos.find((x) => x.id === disco);
    if (!d) return { ok: false, erro: 'disco' };
    const espera = () => new Promise((ok) => setTimeout(ok, 120));
    if (apagar !== undefined) {
      // como o ekfrase-instalar.sh: o tamanho tem de ser o do disco que a tela mostrou
      if (apagar !== d.tamanho) return { ok: false, erro: 'disco' };
      aoPasso('apagar', 0, 0);
      await espera();
    } else {
      if (d.writer) return { ok: false, erro: 'ja-instalado' };
      if (d.livre < 8 * 1024 ** 3) return { ok: false, erro: 'sem-espaco' };
    }
    const total = 600 * 1024 ** 2;
    aoPasso('particoes', 0, 0);
    await espera();
    for (let feito = 0; feito <= total; feito += total / 4) {
      aoPasso('copiar', feito, total);
      await espera();
    }
    for (const p of ['conferir', 'textos', 'entrada'] as const) {
      aoPasso(p, 0, 0);
      await espera();
    }
    this.instalou = apagar === undefined ? { disco, levar } : { disco, levar, apagar };
    this.interno = apagar === undefined ? 'instalado' : 'todo';
    return { ok: true };
  }

  async desligar(): Promise<void> {
    this.saiu = 'desligar';
  }

  async reiniciar(): Promise<void> {
    this.saiu = 'reiniciar';
  }

  /**
   * As duas cópias simuladas (docs/ATUALIZACOES.md §4): liga pela A, na versão `EKFRASE_CASCA_OS_VERSAO` (padrão 0.2.0);
   * `EKFRASE_CASCA_OS_VOLTOU=<versão>` = a última atualização (essa versão, na B) não ligou e o GRUB voltou.
   */
  private boot: EstadoBoot | null = null;
  /** Para os testes: as versões que o `aplicar` simulado gravou e se a casca confirmou. */
  aplicadas: string[] = [];
  confirmou = false;

  private bootSimulado(): EstadoBoot {
    if (!this.boot) {
      const voltou = process.env['EKFRASE_CASCA_OS_VOLTOU'];
      this.boot = { lado: 'live', versao: this.versao(), atual: 'live', reserva: voltou ? { lado: 'live-b', versao: voltou } : null, novo: null, falhou: voltou ? { lado: 'live-b', versao: voltou } : null };
      // só o app (U3): `EKFRASE_CASCA_OS_APP=<versão> tentando|confirmado` (o pacote no lugar) e `_APP_FALHOU=<versão>`
      const [v, sit] = (process.env['EKFRASE_CASCA_OS_APP'] ?? '').split(' ');
      const noLugar = v && VERSAO_DO_PEDIDO.test(v) && (sit === 'tentando' || sit === 'confirmado');
      const falhou = process.env['EKFRASE_CASCA_OS_APP_FALHOU'];
      // como o serviço: o app em teste é também o novo do estado (até confirmar)
      this.boot.app = { versao: noLugar ? v : null, situacao: noLugar ? sit : 'imagem', novo: noLugar && sit === 'tentando' ? v : null, falhou: falhou && VERSAO_DO_PEDIDO.test(falhou) ? falhou : null };
    }
    return this.boot;
  }

  async estadoBoot(): Promise<EstadoBoot | null> {
    return structuredClone(this.bootSimulado());
  }

  async aplicarAtualizacao(versao: string, aoPasso: (passo: PassoAtualizar, feito: number, total: number) => void): Promise<{ ok: true } | { ok: false; erro: ErroAplicar }> {
    if (!VERSAO_DO_PEDIDO.test(versao)) return { ok: false, erro: 'pedido' };
    const b = this.bootSimulado();
    if (b.atual !== b.lado) return { ok: false, erro: 'pendente' };
    // como o serviço: só o que a casca baixou para a pasta da versão
    const pasta = join(this.caminhos.dados, 'Ekfrase Writer', '.atualizacao', versao);
    if (!existsSync(join(pasta, `ekfrase-writer-os-${versao}.atualizacao.json.minisig`))) return { ok: false, erro: 'arquivos' };
    const total = 600 * 1024 ** 2;
    for (let feito = 0; feito <= total; feito += total / 4) {
      aoPasso('copiar', feito, total);
      await new Promise((ok) => setTimeout(ok, 80));
    }
    aoPasso('conferir', 0, 0);
    aoPasso('grub', 0, 0);
    const outro: LadoOS = b.lado === 'live' ? 'live-b' : 'live';
    b.reserva = { lado: outro, versao };
    b.novo = { lado: outro, versao, tentativas: 0 };
    this.aplicadas.push(versao);
    return { ok: true };
  }

  async confirmarBoot(): Promise<boolean> {
    this.confirmou = true;
    return true;
  }

  /** Só o app (U3) simulado: `EKFRASE_CASCA_OS_BASE` (padrão 64 `a`; `nenhuma` = a imagem de antes da U3). */
  base(): string | null {
    const b = process.env['EKFRASE_CASCA_OS_BASE'] ?? 'a'.repeat(64);
    return /^[0-9a-f]{64}$/.test(b) ? b : null;
  }

  /** Para os testes: os apps que o `aplicar-app` simulado gravou, se a casca confirmou e se pediu para reabrir. */
  appsAplicados: string[] = [];
  confirmouApp = false;
  pediuReabrir = false;

  async aplicarApp(versao: string, aoPasso: (passo: PassoAtualizar, feito: number, total: number) => void): Promise<{ ok: true } | { ok: false; erro: ErroAplicar }> {
    if (!VERSAO_DO_PEDIDO.test(versao)) return { ok: false, erro: 'pedido' };
    const pasta = join(this.caminhos.dados, 'Ekfrase Writer', '.atualizacao', `app-${versao}`);
    if (!existsSync(join(pasta, `ekfrase-writer-os-${versao}.app.json.minisig`))) return { ok: false, erro: 'arquivos' };
    aoPasso('copiar', 0, 1);
    await new Promise((ok) => setTimeout(ok, 50));
    aoPasso('copiar', 1, 1);
    aoPasso('conferir', 0, 0);
    const b = this.bootSimulado();
    b.app = { ...(b.app ?? { versao: null, situacao: 'imagem', novo: null, falhou: null }), novo: versao };
    this.appsAplicados.push(versao);
    return { ok: true };
  }

  async confirmarApp(): Promise<boolean> {
    this.confirmouApp = true;
    // como o serviço: o app em teste passa a ser o atual
    const a = this.bootSimulado().app;
    if (a?.situacao === 'tentando' && a.versao) this.boot!.app = { ...a, situacao: 'confirmado', novo: null };
    return true;
  }

  // a passagem simulada: um arquivo na pasta do sistema simulado (o chaveiro do kernel só existe no Linux de verdade)
  async guardarPassagem(dados: string): Promise<boolean> {
    writeFileSync(join(this.caminhos.run, 'passagem'), dados);
    return true;
  }

  async tirarPassagem(): Promise<string | null> {
    const f = join(this.caminhos.run, 'passagem');
    if (!existsSync(f)) return null;
    const d = readFileSync(f, 'utf8');
    rmSync(f, { force: true });
    return d;
  }

  pedirReabrir(): void {
    this.pediuReabrir = true;
  }

  canal(): 'estavel' | 'teste' {
    return process.env['EKFRASE_CASCA_OS_CANAL'] === 'teste' ? 'teste' : 'estavel';
  }

  versao(): string {
    return process.env['EKFRASE_CASCA_OS_VERSAO'] || '0.2.0';
  }

  kernel(): string {
    return 'simulado';
  }

  /** No simulado, a pasta `leds/` faz o papel de `/sys/class/leds`. */
  luzesDoTeclado(): { num: boolean | null; caps: boolean | null } {
    return lerLuzes(join(this.raiz, 'leds'));
  }

  fabricante(): string {
    return process.env['EKFRASE_CASCA_OS_MARCA'] ?? 'LENOVO';
  }

  secureBoot(): 'desconhecido' {
    return 'desconhecido';
  }

  /** Para os testes: começar de novo (outro boot). */
  limpar(): void {
    rmSync(this.caminhos.ram, { recursive: true, force: true });
    mkdirSync(this.caminhos.ram, { recursive: true });
  }
}
