// SPDX-License-Identifier: MPL-2.0

/**
 * APAGAR, RESTAURAR E OS CONFLITOS NO WRITER (AP-5): as telas são as comuns (`Ciclo.tsx` do `@ekfrase/interface`); aqui fica o
 * que elas precisam saber do Writer.
 *
 * São duas lixeiras. A da estante tem o que ESTA pessoa apagou, em qualquer história. A de cada história tem o que qualquer pessoa
 * apagou nela e quem está olhando pode restaurar (o autor e os administradores, tudo; quem escreve, o que é dele).
 */
import { ApagarEspaco, FaixaDeConflitos, Lixeira as LixeiraDoCiclo, type CicloNasTelas } from '@ekfrase/interface/Ciclo.tsx';
import { dataEHora, textoDoPrazo } from '@ekfrase/interface/ciclo-textos.ts';
import { type EscritaNoNucleo, type ItemDaLixeira, type MembrosDaHistoria } from '@ekfrase/writer-nucleo/nucleo';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { nomeNaPresenca } from './Compartilhar.tsx';
import { pulsar, useSessao } from './estado.ts';
import { t, tr } from './textos.ts';
import { Camada, avisar } from './ui.tsx';

/** Muda quando uma história com pergunta ou na lixeira abre, ou quando o índice da pessoa muda. */
function usePendentes(n: EscritaNoNucleo | null): number {
  const [vez, setVez] = useState(0);
  useEffect(() => {
    if (!n) return undefined;
    let vivo = true;
    let abrindo = false;
    let deNovo = false;
    const abrir = async () => {
      if (abrindo) return void (deNovo = true);
      abrindo = true;
      do {
        deNovo = false;
        await n.abrirPendentes().catch(() => undefined);
      } while (deNovo && vivo);
      abrindo = false;
      if (vivo) setVez((x) => x + 1);
    };
    void abrir();
    const parar = n.indiceDoCiclo.aoMudar(() => void abrir());
    return () => {
      vivo = false;
      parar();
    };
  }, [n]);
  return vez;
}

/** O ciclo de cada história como as telas comuns o pedem: restaurar uma história inteira é do núcleo, que traz as ideias dela. */
function ciclosParaAsTelas(n: EscritaNoNucleo): CicloNasTelas[] {
  return n.historiasComCiclo().map(({ id, titulo, ciclo }) => ({
    espaco: ciclo.espaco,
    perguntas: () => ciclo.perguntas(),
    detalhes: (p) => ciclo.detalhes(p),
    responder: (p, r) => ciclo.responder(p, r).finally(pulsar),
    // na lixeira da estante, a cena e o capítulo dizem de que história são
    lixeira: () =>
      ciclo.lixeira().map((x) =>
        x.doc === ciclo.doc || x.junto ? x : { ...x, nome: t('writer.lixeira.na-historia', { nome: x.nome || t('writer.cena.sem-titulo'), historia: titulo || t('writer.historia.sem-titulo') }) },
      ),
    restaurar: (docs) => (docs.includes(ciclo.doc) ? n.restaurar('historias', id) : n.restaurarDaLixeira(id, docs)).finally(pulsar),
    apagarDeVez: (docs) => ciclo.apagarDeVez(docs),
    aoMudar: (f) => ciclo.aoMudar(f),
  }));
}

/** O aviso no alto das telas quando há algo para responder. */
export function AvisoDeConflitos() {
  const n = useSessao().nucleo;
  const vez = usePendentes(n);
  const ciclos = useMemo(() => (n ? ciclosParaAsTelas(n) : []), [n, vez]);
  if (!n) return null;
  return (
    <div class="faixa-conflitos" data-teste="faixa-conflitos">
      <FaixaDeConflitos t={t} idioma={tr.idioma()} ciclos={ciclos} indice={n.indiceDoCiclo} eu={n.pessoa} nomes={{ pessoas: n.nomesDasPessoas() }} />
    </div>
  );
}

/** A lixeira da pessoa, na estante. */
export function LixeiraDaEstante({ fechar }: { fechar: () => void }) {
  const n = useSessao().nucleo;
  const vez = usePendentes(n);
  const ciclos = useMemo(() => (n ? ciclosParaAsTelas(n) : []), [n, vez]);
  if (!n) return null;
  return (
    <Camada tipo="gaveta" titulo={t('writer.lixeira.titulo')} fechar={fechar} teste="lixeira-estante">
      <LixeiraDoCiclo t={t} idioma={tr.idioma()} ciclos={ciclos} indice={n.indiceDoCiclo} classe="lixeira-comum" />
    </Camada>
  );
}

/** A lixeira de uma história: o que foi apagado nela, por quem, e o que ainda dá para restaurar. */
export function LixeiraDaHistoria({ historiaId, membros, fechar }: { historiaId: string; membros: MembrosDaHistoria | null; fechar: () => void }) {
  const s = useSessao();
  const n = s.nucleo;
  const [itens, setItens] = useState<ItemDaLixeira[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [recado, setRecado] = useState('');
  const onde = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!n) return undefined;
    let vivo = true;
    const ler = () =>
      void n
        .lixeiraDaHistoria(historiaId)
        .then((x) => vivo && setItens(x))
        .catch(() => vivo && setItens([]));
    ler();
    const parar = s.aoMudar(ler);
    const relogio = setInterval(ler, 60_000);
    return () => {
      vivo = false;
      parar();
      clearInterval(relogio);
    };
  }, [n, s, historiaId]);
  // a linha em que a pessoa estava some ao restaurar: o foco vai ao recado
  useEffect(() => {
    if (recado) onde.current?.focus();
  }, [recado]);
  if (!n) return null;

  const nomeDe = (x: ItemDaLixeira) => x.nome || t(x.tipo === 'capitulo' ? 'writer.capitulo.sem-titulo' : 'writer.cena.sem-titulo');
  const quem = (x: ItemDaLixeira): string => {
    if (x.pessoa === '') return t('writer.compartilhar.alguem');
    if (x.pessoa === n.pessoa) return t('writer.lixeira.voce');
    return x.nomeDePessoa || nomeNaPresenca({ pessoa: x.pessoa, nome: '' }, membros);
  };
  const restaurar = async (x: ItemDaLixeira) => {
    setOcupado(true);
    try {
      await n.restaurarDaLixeira(historiaId, x.docs);
      setItens((l) => l?.filter((y) => y !== x) ?? null);
      setRecado(t('nucleo.ciclo.lixeira.restaurado', { nome: nomeDe(x) }));
      pulsar();
    } catch (e) {
      avisar(t((e as { codigo?: string }).codigo === 'definitivo' ? 'nucleo.ciclo.lixeira.tarde' : 'nucleo.ciclo.erro'), 'erro');
    } finally {
      setOcupado(false);
    }
  };
  return (
    <Camada tipo="gaveta" titulo={t('writer.lixeira.da-historia')} fechar={fechar} teste="lixeira-historia">
      <div class="alteracoes-caixa">
        <p class="dica">{t('writer.lixeira.dica')}</p>
        <p class={recado ? 'dica' : 'so-leitor'} role="status" tabIndex={-1} ref={onde} data-teste="lixeira-recado">
          {recado}
        </p>
        {itens === null ? (
          <p class="carregando">{t('writer.carregando')}</p>
        ) : itens.length === 0 ? (
          <p class="dica" data-teste="lixeira-vazia">
            {t('writer.lixeira.vazia')}
          </p>
        ) : (
          <ul class="alteracoes-lista">
            {itens.map((x) => (
              <li key={`${x.pessoa} ${x.lote}`} class="alteracao-item" data-tipo={x.tipo} data-teste="lixeira-item">
                <strong>{t(`writer.alteracoes.tipo.${x.tipo}`, { titulo: nomeDe(x) })}</strong>
                <span class="fio-meta">
                  {t('writer.lixeira.quem', { quem: quem(x), quando: dataEHora(tr.idioma(), x.quando) })} · {textoDoPrazo(t, x.quando, Date.now())}
                </span>
                <div class="alteracao-rodape">
                  <button type="button" class="botao pequeno" disabled={ocupado} onClick={() => void restaurar(x)} data-teste="lixeira-restaurar">
                    {t('nucleo.ciclo.lixeira.restaurar')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Camada>
  );
}

/** A pergunta antes de apagar a história inteira (só o autor). As ideias vão para as soltas, pelo núcleo. */
export function ApagarHistoria({ id, titulo, fechar, aoApagar }: { id: string; titulo: string; fechar: () => void; aoApagar: () => void }) {
  const n = useSessao().nucleo;
  const [ciclo, setCiclo] = useState<{ escritores(): Promise<string[]>; apagarEspaco(nome: string): Promise<void> } | null>(null);
  useEffect(() => {
    let vivo = true;
    void n
      ?.cicloDaHistoria(id)
      .then((c) => vivo && setCiclo({ escritores: () => c.escritores(), apagarEspaco: () => n.apagarHistoria(id) }))
      .catch(() => vivo && (avisar(t('nucleo.ciclo.erro'), 'erro'), fechar()));
    return () => {
      vivo = false;
    };
  }, [n, id]);
  if (!ciclo) return null;
  return (
    <ApagarEspaco t={t} ciclo={ciclo} app="writer" nome={titulo} fechar={fechar} aoApagar={aoApagar}>
      <p class="ekf-paragrafo">{t('writer.historia.apagar-ideias')}</p>
    </ApagarEspaco>
  );
}
