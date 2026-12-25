// SPDX-License-Identifier: MPL-2.0

/**
 * O Maker no núcleo, no navegador (X6): monta as `Dependencias` do `nucleo.ts` com o que é do navegador (as chaves deste
 * aparelho, o IndexedDB da pessoa, a ponte, o canal e as travas entre as abas; na X6b, as rotas da lista de membros e a
 * lista guardada no `localStorage`).
 *
 * **Quando liga:** com a conta com chaves aberta aqui, o IndexedDB e a geração 1; e só quando a ponte diz que esta conta
 * grava documentos (`docs/espacos` → `grava`: o interruptor do site) ou quando este navegador já passou ao núcleo antes
 * (`ekfrase.maker.nucleo.<pessoa>`). Senão, `null`: o Maker segue com o caminho de antes (a nuvem `documentos/*`).
 */
import { conferirCertificado } from '@ekfrase/identidade';
import { chaves, ponte } from '@ekfrase/interface';
import { ArmazemIndexedDB, canalDoNavegador, Lider, nomeDasAbas, PorteiroSimples, type Porteiro } from '@ekfrase/sincronia';
import { nuvemDoEspaco, TransportePonte, type Lembranca, type PedirAPonte } from '@ekfrase/transporte';
import { lerListaDaPonte, MakerNoNucleo, type ConviteDaPonte, type Guardado, type PonteDosMembros } from './nucleo';

const PASSOU = 'ekfrase.maker.nucleo.';
const CURSOR = 'ekfrase.docs.cursor.';

function ler(chave: string): string | null {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}

function gravar(chave: string, valor: string): void {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    // barrado: segue sem lembrar
  }
}

/** O endereço do aparelho de um certificado ('' se não confere). */
function enderecoDoCertificado(c: unknown): string {
  const x = conferirCertificado(c);
  return x.ok ? x.aparelho : '';
}

/** O cursor de cada espaço na ponte, guardado no navegador (o mesmo para todas as abas). */
const lembranca: Lembranca = { ler: (c) => ler(CURSOR + c), gravar: (c, v) => gravar(CURSOR + c, v) };

/** A lista de membros de cada mundo, guardada no navegador (abrir sem internet). */
const guardado: Guardado = {
  ler,
  gravar: (c, v) => {
    if (v !== null) return gravar(c, v);
    try {
      localStorage.removeItem(c);
    } catch {
      // barrado
    }
  },
};

/** As rotas da lista de membros na ponte (`docs/membros`, `docs/convite`). */
const membros: PonteDosMembros = {
  listar: async (espaco) => {
    const r = await ponte.pedir('GET', `docs/membros?espaco=${encodeURIComponent(espaco)}`);
    if (!r.ok) return r.erro === 'espaco' ? 'fora' : null;
    return lerListaDaPonte(r);
  },
  escrever: async (espaco, entrada) => {
    const r = await ponte.pedir('POST', 'docs/membros', { espaco, entrada });
    return r.ok ? { ok: true } : { ok: false, erro: r.erro };
  },
  convite: async (espaco, n, segredo) => {
    const r = await ponte.pedir<Partial<ConviteDaPonte>>('POST', 'docs/convite', { espaco, n, segredo });
    if (!r.ok || !r.ultimo || typeof r.nome !== 'string') return null;
    return { dono: r.dono, convite: r.convite, ultimo: r.ultimo, nome: r.nome, membro: typeof r.membro === 'string' ? r.membro : null };
  },
};

export interface NucleoNoNavegador {
  readonly nucleo: MakerNoNucleo;
  /** Os nomes dos aparelhos da conta (endereço → nome), para a "Rede e aparelhos". */
  readonly nomes: Readonly<Record<string, string>>;
  /** Este navegador já tinha passado ao núcleo antes (a migração daqui já correu). */
  readonly jaPassou: boolean;
}

/** Liga o Maker no núcleo, ou `null` (o caminho de antes). Nunca lança. */
export async function ligarNoNavegador(): Promise<NucleoNoNavegador | null> {
  try {
    if ((await chaves.verChaves()).ok === false && !chaves.estadoDasChaves()) return null;
    const ap = chaves.aparelhoParaDocumentos();
    const publicas = chaves.estadoDasChaves()?.pessoa;
    if (!ap || !publicas) return null;
    const jaPassou = ler(PASSOU + ap.pessoa) !== null;
    if (!jaPassou) {
      const r = await ponte.pedir<{ grava?: boolean }>('GET', 'docs/espacos');
      if (!r.ok || r.grava !== true) return null;
    }
    const armazem = await ArmazemIndexedDB.abrir(ap.pessoa);
    const simples = new PorteiroSimples();
    simples.apresentar(ap.certificado);
    const conta = await chaves.aparelhosDaConta(ap.pessoa);
    const nomes: Record<string, string> = { ...conta.nomes };
    for (const c of conta.certificados) simples.apresentar(c);
    for (const r of conta.revogacoes) simples.revogar(r);
    simples.definirPapel(ap.pessoa, 'dono');
    // o aparelho que a pessoa apresentou depois que esta página abriu: o porteiro pergunta de novo à ponte (no máximo a
    // cada 10 s) e, se aprendeu alguém, a troca refaz o que foi recusado como `desconhecido`
    let nucleo: MakerNoNucleo | null = null;
    let ultimaVez = 0;
    let aprendeuCedo = false;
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
      Object.assign(nomes, novo.nomes);
      if (aprendeu && !nucleo) aprendeuCedo = true;
      if (aprendeu) {
        nucleo?.olharAvisos();
        await nucleo?.trocarDeNovo().catch(() => undefined);
      }
    };
    const porteiro: Porteiro = {
      aparelho: (e) => {
        const r = simples.aparelho(e);
        if (!r.ok && r.erro === 'desconhecido') void aprender();
        return r;
      },
      papel: (p, d) => simples.papel(p, d),
      pessoaDoAparelho: (e) => simples.pessoaDoAparelho(e),
    };
    const daPessoa = (a: string) => {
      const x = porteiro.aparelho(a);
      return x.ok && x.pessoa === ap.pessoa;
    };
    nucleo = await MakerNoNucleo.ligar({
      pessoa: ap.pessoa,
      publicas: { assinar: publicas.assinar, cifrar: publicas.cifrar },
      identidade: ap.identidade,
      certificado: ap.certificado,
      geracoes: () => chaves.geracoesDesteAparelho(),
      armazem,
      porteiro,
      canal: canalDoNavegador(nomeDasAbas(ap.pessoa)),
      caminhos: () => [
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
      ],
      lider: (nome) => new Lider(nome),
      nuvem: (e) => nuvemDoEspaco(ponte.pedir as PedirAPonte, e.nome),
      conflitos: () => simples.conflitos(),
      membros,
      guardado,
    });
    gravar(PASSOU + ap.pessoa, String(Date.now()));
    if (aprendeuCedo) void nucleo.trocarDeNovo().catch(() => undefined);
    return { nucleo, nomes, jaPassou };
  } catch {
    return null;
  }
}

/** O mundo que este navegador abriu por último (da pessoa). */
export function ultimoMundo(pessoa: string): string | null {
  return ler(`ekfrase.maker.ultimo.${pessoa}`);
}

export function lembrarUltimoMundo(pessoa: string, id: string): void {
  gravar(`ekfrase.maker.ultimo.${pessoa}`, id);
}

/** O rascunho deste navegador já migrou para o núcleo? */
export function rascunhoMigrado(pessoa: string): boolean {
  return ler(`ekfrase.maker.rascunho-migrado.${pessoa}`) !== null;
}

export function marcarRascunhoMigrado(pessoa: string): void {
  gravar(`ekfrase.maker.rascunho-migrado.${pessoa}`, String(Date.now()));
}
