// SPDX-License-Identifier: MPL-2.0

/**
 * AS TELAS DO CICLO, para ver e conferir sem app nenhum (AP-3): o `CicloDoEspaco` de verdade, em aparelhos na memória, com a
 * Ana (o computador, o celular e um tablet que já saiu da conta) e a Bia, que escreve com ela. `?tela=` escolhe:
 * `conflitos`, `copia`, `lixeira`, `vazia`, `apagar`, `apagar-so` e `aparelhos` (este com as respostas da ponte imitadas).
 */
import '@fontsource/cormorant-garamond/latin-700.css';
import '@fontsource/atkinson-hyperlegible-next/latin-400.css';
import '@fontsource/atkinson-hyperlegible-next/latin-700.css';
import '@ekfrase/nucleo/estilo/tokens.css';
import '@ekfrase/nucleo/estilo/base.css';
import { apresentarAparelho, Chaveiro, revogarAparelho, novaChaveDeDocumento, novaPessoa, novoAparelho, type ChaveDeDocumento, type Identidade } from '@ekfrase/identidade';
import { aplicarTema, criarTradutor, iniciarIdioma, montarCatalogo, temaAtual } from '@ekfrase/nucleo';
import { ArmazemMemoria, CicloDoEspaco, docDoEspaco, Documento, IndiceDoCiclo, PorteiroSimples, TIPO_DO_INDICE_DO_CICLO } from '@ekfrase/sincronia';
import { render, type ComponentChild } from 'preact';
import { ApagarEspaco, ChavesDaConta, FaixaDeConflitos, Lixeira, ResolverConflitos, type NomesDoCiclo } from '../../src/index.ts';

const tr = criarTradutor(montarCatalogo(import.meta.glob('../../../../locales/*/*.json', { eager: true, import: 'default' })));
const t = tr.t;
const HORA = 3_600_000;
const ESPACO = 'historia-da-ana';

const pessoas = { ana: novaPessoa().identidade, bia: novaPessoa().identidade };
type Quem = keyof typeof pessoas;
const chaves = new Map<string, ChaveDeDocumento>();
const chaveiro = (id: string): Chaveiro => {
  if (!chaves.has(id)) chaves.set(id, novaChaveDeDocumento(id));
  const c = new Chaveiro(id);
  c.guardar(chaves.get(id) as ChaveDeDocumento);
  return c;
};
const certificados: ReturnType<typeof apresentarAparelho>[] = [];

class Aparelho {
  readonly identidade: Identidade = novoAparelho().identidade;
  readonly armazem = new ArmazemMemoria();
  readonly porteiro = new PorteiroSimples();
  readonly abertos = new Map<string, Documento>();
  readonly copias: string[][] = [];
  hora = Date.now();
  ciclo!: CicloDoEspaco;
  indice!: IndiceDoCiclo;
  readonly quem: Quem;
  readonly nome: string;
  constructor(quem: Quem, nome: string) {
    this.quem = quem;
    this.nome = nome;
    certificados.push(apresentarAparelho(pessoas[quem], this.identidade, nome));
  }
  async ligar(app = 'writer'): Promise<this> {
    for (const c of certificados) this.porteiro.apresentar(c);
    this.porteiro.definirPapel(pessoas.ana.endereco, 'dono');
    this.porteiro.definirPapel(pessoas.bia.endereco, 'escritor');
    const agora = () => this.hora;
    const comum = { armazem: this.armazem, identidade: this.identidade, porteiro: this.porteiro, agrupar: 5, agora };
    const id = `ciclo-${this.quem}`;
    this.indice = new IndiceDoCiclo(await Documento.abrir({ ...comum, id, tipo: TIPO_DO_INDICE_DO_CICLO, chaveiro: chaveiro(id) }));
    this.ciclo = await CicloDoEspaco.abrir({
      ...comum,
      espaco: ESPACO,
      app,
      pessoa: pessoas[this.quem].endereco,
      dona: pessoas.ana.endereco,
      chaveiroDe: chaveiro,
      abrir: (doc) => this.abrir(doc),
      documentos: async () => (await this.armazem.documentos()).map((i) => i.id).filter((d) => d.startsWith('doc-')),
      indice: this.indice,
      ganchos: {
        novoDocumento: (de) => this.abrir(`copia-${de}`),
        aoResgatar: () => undefined,
        aoManterNovo: () => undefined,
        aoGuardarCopia: async ({ documentos }) => void this.copias.push([...documentos]),
      },
    });
    return this;
  }
  async abrir(id: string): Promise<Documento> {
    const ja = this.abertos.get(id);
    if (ja) return ja;
    const d = await Documento.abrir({
      id,
      tipo: 'cena',
      armazem: this.armazem,
      identidade: this.identidade,
      porteiro: this.porteiro,
      chaveiro: chaveiro(id),
      agrupar: 5,
      agora: () => this.hora,
      ...(id.startsWith('doc-') ? { ciclo: this.ciclo } : {}),
    });
    this.abertos.set(id, d);
    return d;
  }
  async escrever(id: string): Promise<void> {
    const d = await this.abrir(id);
    d.mudar((y) => y.getText('t').insert(0, 'Era uma vez. '));
    await d.descarregar();
  }
}

/** Passa tudo de um aparelho a outro, como a rede faria. */
async function passar(de: Aparelho, para: Aparelho): Promise<void> {
  for (const d of [...de.abertos.values(), de.indice.documento]) await d.descarregar();
  for (const { id } of await de.armazem.documentos()) {
    const destino = id === docDoEspaco(ESPACO) ? para.ciclo.reservado : id.startsWith('ciclo-') ? (de.quem === para.quem ? para.indice.documento : null) : await para.abrir(id);
    await destino?.receber((await de.armazem.registros(id)).map((r) => r.bytes));
  }
  await para.ciclo.conferir();
}

const pc = new Aparelho('ana', 'Chrome no Windows');
const cel = new Aparelho('ana', 'Safari no iPhone');
const tablet = new Aparelho('ana', 'Tablet da sala');
const bia = new Aparelho('bia', 'Firefox no Linux');
const nomes: NomesDoCiclo = {
  aparelhos: Object.fromEntries([pc, cel, tablet].map((a) => [a.identidade.endereco, a.nome])),
  pessoas: { [pessoas.ana.endereco]: 'Ana', [pessoas.bia.endereco]: 'Bia' },
};
const agora = Date.now();

async function conflitos(): Promise<Aparelho> {
  for (const a of [pc, cel, tablet, bia]) await a.ligar();
  const docs = ['doc-porto', 'doc-carta', 'doc-farol', 'doc-mare'];
  for (const a of [pc, cel, tablet, bia]) a.hora = agora - 60 * HORA;
  for (const d of docs) await pc.escrever(d);
  for (const a of [cel, tablet, bia]) await passar(pc, a);
  const apagar = async (a: Aparelho, horas: number, doc: string, nome: string) => {
    a.hora = agora - horas * HORA;
    await a.ciclo.apagar([{ doc, nome }]);
  };
  await apagar(pc, 30, 'doc-porto', 'O porto de Santa Cruz');
  await apagar(pc, 20, 'doc-carta', 'A carta que nunca chegou');
  await apagar(bia, 10, 'doc-farol', 'O faroleiro');
  await apagar(tablet, 9, 'doc-mare', '');
  cel.hora = agora - 25 * HORA;
  await cel.escrever('doc-carta');
  cel.hora = agora - 5 * HORA;
  for (const d of ['doc-porto', 'doc-farol', 'doc-mare']) await cel.escrever(d);
  cel.hora = agora;
  for (const a of [pc, bia, tablet]) await passar(a, cel);
  // o tablet saiu da conta depois de apagar
  cel.porteiro.revogar(revogarAparelho(pessoas.ana, tablet.identidade.endereco));
  await cel.ciclo.conferir();
  return cel;
}

async function historia(comBia: boolean): Promise<void> {
  for (const a of [pc, bia]) await a.ligar();
  await pc.escrever('doc-um');
  await passar(pc, bia);
  if (comBia) await bia.escrever('doc-dois');
  await passar(bia, pc);
}

async function lixeira(): Promise<Aparelho> {
  await pc.ligar();
  const apagar = async (horas: number, itens: Array<[string, string]>) => {
    pc.hora = agora - horas * HORA;
    for (const [doc] of itens) await pc.escrever(doc);
    await pc.ciclo.apagar(itens.map(([doc, nome]) => ({ doc, nome })));
  };
  await apagar(47.5, [['doc-a', 'Lista do mercado']]);
  await apagar(30, [['doc-b', 'Capítulo 3: a travessia do rio que não tinha ponte'], ['doc-c', 'Cena 1'], ['doc-d', 'Cena 2']]);
  await apagar(2, [['doc-e', '']]);
  pc.hora = agora;
  return pc;
}

/** "Seus aparelhos" com a ponte imitada: um aparelho de agora, um de um mês e um de mais de um ano. */
function imitarAPonte(): void {
  const eu = pessoas.ana;
  const linha = (a: Aparelho, i: number, visto: string | null, este = false) => ({ endereco: a.identidade.endereco, nome: a.nome, criado: agora - 500 * 24 * HORA, visto_em: visto, revogacao: null, tirado_em: null, este, certificado: certificados[i] });
  const diasAtras = (n: number) => new Date(agora - n * 24 * HORA).toISOString().slice(0, 19).replace('T', ' ');
  const rotas: Record<string, object> = {
    'chaves/eu': { chaves: { antiga: false, kdf: null, pessoa: { endereco: eu.endereco, assinar: '', cifrar: '' }, cofre: null, trancado: false, redefinida_em: null, espera_ate: null, caixa: null, geracao: 1, kit_conferido: true, aparelho: pc.identidade.endereco, desafio: '' } },
    'chaves/aparelhos': { aparelhos: [linha(pc, 0, diasAtras(0), true), linha(cel, 1, diasAtras(30)), linha(tablet, 2, diasAtras(400))] },
    'chaves/pedidos': { pedidos: [] },
  };
  globalThis.fetch = async (alvo) => {
    const rota = Object.keys(rotas).find((r) => String(alvo).includes(r));
    return new Response(JSON.stringify({ ok: true, csrf: 'x', conta: null, ...(rota ? rotas[rota] : {}) }), { headers: { 'content-type': 'application/json' } });
  };
}

async function montar(tela: string): Promise<ComponentChild> {
  const dados = (a: Aparelho) => ({ t, idioma: tr.idioma(), ciclos: [a.ciclo], indice: a.indice, eu: pessoas[a.quem].endereco, nomes });
  if (tela === 'aparelhos') {
    imitarAPonte();
    return <ChavesDaConta t={t} idioma={tr.idioma()} />;
  }
  if (tela === 'lixeira') return <Lixeira {...dados(await lixeira())} />;
  if (tela === 'vazia') return <Lixeira {...dados(await pc.ligar())} />;
  if (tela === 'apagar' || tela === 'apagar-so') {
    await historia(tela === 'apagar');
    return <ApagarEspaco t={t} ciclo={pc.ciclo} app="writer" nome="A ponte" fechar={() => document.body.setAttribute('data-fechou', 'sim')} />;
  }
  if (tela === 'copia') {
    await historia(true);
    await pc.ciclo.apagarEspaco('A ponte');
    await passar(pc, bia);
    return <ResolverConflitos {...dados(bia)} />;
  }
  const a = await conflitos();
  return (
    <>
      <FaixaDeConflitos {...dados(a)} />
      {tela === 'conflitos' && <ResolverConflitos {...dados(a)} />}
    </>
  );
}

iniciarIdioma(tr);
aplicarTema(temaAtual());
const tela = new URLSearchParams(location.search).get('tela') ?? 'conflitos';
void montar(tela).then((filho) => render(<main style={{ maxWidth: '44rem', margin: '0 auto', padding: '1rem' }}>{filho}</main>, document.getElementById('app') as HTMLElement));
