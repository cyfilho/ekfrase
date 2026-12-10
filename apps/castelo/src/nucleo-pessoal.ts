// SPDX-License-Identifier: MPL-2.0

/**
 * A ligação do documento `pessoal` do Castelo ao núcleo no navegador (X10):
 * - quando a conta está aberta e o cofre desbloqueado, abre o documento `pessoal` no IndexedDB da pessoa;
 * - se a ponte diz `grava` (ou este navegador já gravou antes), liga a `TransportePonte`; senão, guarda só no aparelho;
 * - se o documento ainda estiver vazio, semeia de forma leve com as preferências já salvas no navegador.
 */
import { conferirCertificado } from '@ekfrase/identidade';
import { chaves, ponte } from '@ekfrase/interface';
import { ArmazemIndexedDB, canalDoNavegador, Lider, nomeDasAbas, PorteiroSimples, type Porteiro } from '@ekfrase/sincronia';
import { nuvemDoEspaco, TransportePonte, type Lembranca, type PedirAPonte } from '@ekfrase/transporte';
import { PessoalNoNucleo, type OndeNoCastelo, type PreferenciasPessoais } from './pessoal.ts';

export type Onde = 'nuvem' | 'aparelho';

export interface PessoalLigado {
  readonly pessoal: PessoalNoNucleo;
  readonly onde: Onde;
}

const GRAVOU = 'ekfrase.castelo.grava.';
const CURSOR = 'ekfrase.docs.cursor.';

function ler(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}

function gravar(chave: string, valor: string | null): void {
  try {
    if (valor === null) localStorage.removeItem(chave);
    else localStorage.setItem(chave, valor);
  } catch {
    // sem armazenamento
  }
}

const lembranca: Lembranca = { ler: (c) => ler(CURSOR + c), gravar: (c, v) => gravar(CURSOR + c, v) };

function enderecoDoCertificado(c: unknown): string {
  const x = conferirCertificado(c);
  return x.ok ? x.aparelho : '';
}

/** Lê as preferências salvas localmente para semeadura leve de um documento `pessoal` ainda vazio. */
export function lerPreferenciasLocais(): PreferenciasPessoais {
  const tema = ler('ekfrase.tema');
  const idioma = ler('ekfrase.idioma');
  const passeio = ler('ekfrase.passeio');
  const faixa = ler('ekfrase.castelo.faixa');
  const zoomRaw = ler('ekfrase.jogo.zoom');
  const zoom = zoomRaw !== null ? Number(zoomRaw) : NaN;
  let onde: OndeNoCastelo | undefined;
  try {
    const o = JSON.parse(ler('ekfrase.jogo.onde') ?? 'null') as Partial<OndeNoCastelo> | null;
    if (o && typeof o.cena === 'string' && Number.isInteger(o.x) && Number.isInteger(o.y)) onde = { cena: o.cena, x: o.x!, y: o.y! };
  } catch {
    // ignora valor inválido
  }
  return {
    ...(tema === 'claro' || tema === 'escuro' || tema === 'sistema' ? { tema } : {}),
    ...(idioma ? { idioma } : {}),
    ...(passeio === 'sim' || passeio === 'nao' ? { passeio } : {}),
    ...(faixa === 'fechada' ? { faixa: false } : {}),
    ...(Number.isInteger(zoom) && zoom > 0 && zoom <= 12 ? { zoom } : {}),
    ...(onde ? { onde } : {}),
  };
}

/** Liga o documento `pessoal` no núcleo; `null` se sem conta ou com as chaves trancadas. */
export async function ligarPessoalNoNavegador(): Promise<PessoalLigado | null> {
  try {
    if ((await chaves.verChaves()).ok === false && !chaves.estadoDasChaves()) return null;
    const ap = chaves.aparelhoParaDocumentos();
    if (!ap) return null;
    let grava = ler(GRAVOU + ap.pessoa) !== null;
    if (!grava) {
      const r = await ponte.pedir<{ grava?: boolean }>('GET', 'docs/espacos');
      grava = r.ok && r.grava === true;
    }
    const armazem = await ArmazemIndexedDB.abrir(ap.pessoa);
    const simples = new PorteiroSimples();
    simples.apresentar(ap.certificado);
    const conta = await chaves.aparelhosDaConta(ap.pessoa);
    for (const c of conta.certificados) simples.apresentar(c);
    for (const r of conta.revogacoes) simples.revogar(r);
    simples.definirPapel(ap.pessoa, 'dono');

    let pessoal: PessoalNoNucleo | null = null;
    let ultimaVez = 0;
    const aprender = async () => {
      if (Date.now() - ultimaVez < 10_000) return;
      ultimaVez = Date.now();
      const novo = await chaves.aparelhosDaConta(ap.pessoa);
      let aprendeu = false;
      for (const c of novo.certificados) {
        const antes = simples.aparelho(enderecoDoCertificado(c)).ok;
        if (simples.apresentar(c) && !antes) aprendeu = true;
      }
      for (const r of novo.revogacoes) simples.revogar(r);
      if (aprendeu) await pessoal?.sincronizarAgora().catch(() => undefined);
    };

    const porteiro: Porteiro = {
      aparelho: (e) => {
        const r = simples.aparelho(e);
        if (!r.ok && r.erro === 'desconhecido') void aprender();
        return r;
      },
      papel: (p, d) => simples.papel(p, d),
    };
    const daPessoa = (a: string) => {
      const x = porteiro.aparelho(a);
      return x.ok && x.pessoa === ap.pessoa;
    };

    pessoal = await PessoalNoNucleo.abrir({
      pessoa: ap.pessoa,
      identidade: ap.identidade,
      geracoes: () => chaves.geracoesDesteAparelho(),
      armazem,
      porteiro,
      canal: canalDoNavegador(nomeDasAbas(ap.pessoa)),
      caminhos: () =>
        grava
          ? [
              new TransportePonte({
                pedir: ponte.pedir as PedirAPonte,
                eu: ap.identidade.endereco,
                temConta: () => {
                  const c = ponte.contaAtual();
                  return !c.carregando && c.conta !== null;
                },
                online: () => navigator.onLine !== false,
                lembranca,
                daPessoa,
              }),
            ]
          : [],
      lider: (nome) => new Lider(nome),
      conflitos: () => simples.conflitos(),
      ...(grava ? { nuvem: (e: { readonly nome: string }) => nuvemDoEspaco(ponte.pedir as PedirAPonte, e.nome) } : {}),
    });
    if (grava) gravar(GRAVOU + ap.pessoa, String(Date.now()));

    if (pessoal.vazio()) {
      if (pessoal.semearSeVazio(lerPreferenciasLocais())) await pessoal.descarregar().catch(() => undefined);
    }
    return { pessoal, onde: grava ? 'nuvem' : 'aparelho' };
  } catch {
    return null;
  }
}
