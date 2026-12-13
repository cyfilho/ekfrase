// SPDX-License-Identifier: MPL-2.0

/**
 * A ligação do documento `pessoal` do Castelo ao núcleo no navegador (X10):
 * - quando a conta está aberta e o cofre desbloqueado, abre o documento `pessoal` no IndexedDB da pessoa;
 * - se a ponte diz `grava` (ou este navegador já gravou antes), liga a `TransportePonte`; senão, guarda só no aparelho;
 * - se o documento ainda estiver vazio, semeia de forma leve com a semente da conta (o que este aparelho mudou com ela,
 *   `ekfrase.pessoal.semente.<conta>`), em segundo plano e só se a nuvem não tem o documento (RA-5/B1).
 */
import { conferirCertificado } from '@ekfrase/identidade';
import { chaves, ponte } from '@ekfrase/interface';
import { ArmazemIndexedDB, canalDoNavegador, Lider, nomeDasAbas, PorteiroSimples, type Porteiro } from '@ekfrase/sincronia';
import { nuvemDoEspaco, TransportePonte, type Lembranca, type PedirAPonte } from '@ekfrase/transporte';
import { gravarNaSemente, lerSemente, PessoalNoNucleo, type Guardado, type PreferenciasPessoais } from './pessoal.ts';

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

/** O `localStorage`, ou nada (sem armazenamento: a semente não se guarda). */
function guardado(): Guardado | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/**
 * Este aparelho mudou uma preferência com esta conta (RA-5/B1): fica na semente dela, para semear o `pessoal` se ele
 * ainda não existe em lugar nenhum. A casca chama junto do `atualizar`, também com o cofre trancado.
 */
export function lembrarNaSemente(conta: string, parcial: Partial<PreferenciasPessoais>): void {
  const g = guardado();
  if (g) gravarNaSemente(g, conta, parcial);
}

/** Liga o documento `pessoal` no núcleo; `null` se sem conta ou com as chaves trancadas. */
export async function ligarPessoalNoNavegador(idDaConta: string): Promise<PessoalLigado | null> {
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

    // em segundo plano: espera a nuvem dizer que não tem o documento
    const g = guardado();
    if (g && pessoal.vazio()) void pessoal.semearSeNaoHaNaNuvem(lerSemente(g, idDaConta)).catch(() => false);
    return { pessoal, onde: grava ? 'nuvem' : 'aparelho' };
  } catch {
    return null;
  }
}
