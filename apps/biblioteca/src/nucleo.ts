// SPDX-License-Identifier: MPL-2.0

/**
 * A ligação do leitor da Biblioteca ao núcleo no navegador (`apps/biblioteca/src/nucleo.ts`, X10):
 * - quando a conta está aberta e o cofre desbloqueado, abre o documento `leitura` do livro no IndexedDB da pessoa;
 * - se a ponte diz `grava` (ou este navegador já gravou antes), liga a `TransportePonte`; senão, guarda só no aparelho;
 * - se o documento ainda não foi marcado como migrado, traz silenciosamente onde parou e as anotações de `inventario/item`.
 */
import { conferirCertificado } from '@ekfrase/identidade';
import { chaves, ponte } from '@ekfrase/interface';
import { ArmazemIndexedDB, canalDoNavegador, Lider, nomeDasAbas, PorteiroSimples, type Porteiro } from '@ekfrase/sincronia';
import { TransportePonte, type Lembranca, type PedirAPonte } from '@ekfrase/transporte';
import type { DadosLivro } from './anotacoes.ts';
import { LeituraNoNucleo } from './leitura.ts';

export type Onde = 'nuvem' | 'aparelho';

export interface LeituraLigada {
  readonly leitura: LeituraNoNucleo;
  readonly onde: Onde;
}

const GRAVOU = 'ekfrase.biblioteca.grava.';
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
    // sem armazenamento: segue sem lembrar
  }
}

const lembranca: Lembranca = { ler: (c) => ler(CURSOR + c), gravar: (c, v) => gravar(CURSOR + c, v) };

function enderecoDoCertificado(c: unknown): string {
  const x = conferirCertificado(c);
  return x.ok ? x.aparelho : '';
}

/** Liga a leitura cifrada de um livro no núcleo, com migração silenciosa da ponte; `null` se não houver chaves abertas. */
export async function ligarLeituraNoNavegador(
  livroId: string,
  dadosAntigos: () => Promise<DadosLivro | null>,
): Promise<LeituraLigada | null> {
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

    let leitura: LeituraNoNucleo | null = null;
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
      if (aprendeu) await leitura?.sincronizarAgora().catch(() => undefined);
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

    leitura = await LeituraNoNucleo.abrir(livroId, {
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
    });
    if (grava) gravar(GRAVOU + ap.pessoa, String(Date.now()));

    if (!leitura.jaMigrado()) {
      const antigo = await dadosAntigos().catch(() => null);
      const res = leitura.migrarDaPonte(antigo);
      if (res.migrou) await leitura.descarregar().catch(() => undefined);
    }
    return { leitura, onde: grava ? 'nuvem' : 'aparelho' };
  } catch {
    return null;
  }
}
