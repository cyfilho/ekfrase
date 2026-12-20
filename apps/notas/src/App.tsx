// SPDX-License-Identifier: MPL-2.0

/**
 * O Ekfrase Notas (X7-2, DEC-P083): `ekfrase.com/notas/` a entrada (as formas de usar) · `/notas/app` a lista ·
 * `/notas/app/<id>` uma nota · `/notas/app/lixeira` a lixeira. Padrão dos endereços: docs/ENDERECOS.md.
 *
 * As telas são as do pacote (`@ekfrase/notas/tela`); aqui fica a casca (o topo, o rodapé, a entrada) e o núcleo ligado
 * no navegador (`@ekfrase/notas/navegador`, o mesmo do Writer): com a conta, as notas da pessoa (na nuvem quando a ponte grava; senão só aqui);
 * sem conta, "Usar sem conta" guarda as notas só neste aparelho, e entrar depois as leva para a conta.
 */
import { AcoesTopo, ChavesNesteAparelho, EntradaApp, computadorDoEkfrase, RodapeEkfrase, aoMudarEndereco, chaves, definirDetalhesDoFeedback, entradaPedida, irPara, jogo, limparEntradaPedida, noApp, telaNoApp, useConta } from '@ekfrase/interface';
import { IconeNotaNova, TelaDasNotas, type Vista } from '@ekfrase/notas/tela';
import { useEffect, useState } from 'preact/hooks';
import logo from './img/logo-notas.png';
import { diagnosticoDasNotas, levarParaAConta, ligarDaConta, ligarSemConta, semChave, temNotasSemConta, type NotasLigadas } from '@ekfrase/notas/navegador';
import { t, tr } from './textos.ts';

const SEM_CONTA = 'ekfrase.notas.sem-conta';
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function vistaDoEndereco(): Vista {
  const [tela] = telaNoApp('notas') ?? [];
  if (tela === 'lixeira') return { tela: 'lixeira' };
  if (tela && ID.test(tela)) return { tela: 'nota', id: tela };
  return { tela: 'lista' };
}

function useVista(): Vista {
  const [v, setV] = useState(vistaDoEndereco);
  useEffect(() => aoMudarEndereco(() => setV(vistaDoEndereco())), []);
  return v;
}

/** A ideia que uma nota virou mora no Writer (o "virar ideia" só existe lá, X7-3). */
const linkDaIdeia = (ideia: string): string => `${noApp('writer', 'ideias')}?ideia=${encodeURIComponent(ideia)}`;

function ir(v: Vista, trocar = false): void {
  const resto = v.tela === 'nota' ? `/${v.id}` : v.tela === 'lixeira' ? '/lixeira' : '';
  irPara(noApp('notas', resto), { substituir: trocar });
}

const escolheuSemConta = (): boolean => {
  try {
    return localStorage.getItem(SEM_CONTA) === 'sim';
  } catch {
    return false;
  }
};

/** Liga e desliga um caderno por vez (o de antes fecha antes do próximo abrir: a trava de líder é por pessoa). */
let fila: Promise<unknown> = Promise.resolve();

export function App() {
  const { conta, carregando } = useConta();
  const vista = useVista();
  const [, setV] = useState(0);
  useEffect(() => tr.aoTrocar(() => setV((n) => n + 1)), []);
  const [entrada, setEntrada] = useState(() => entradaPedida());
  const [semConta, setSemConta] = useState(escolheuSemConta);
  const [ligado, setLigado] = useState<NotasLigadas | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [levadas, setLevadas] = useState(0);
  // as chaves da conta abriram depois (o kit, o cofre trancado): tenta a conta de novo
  const [vezDasChaves, setVezDasChaves] = useState(0);

  const usar = Boolean(conta) || semConta;
  useEffect(() => {
    if (carregando || !usar) return;
    let vivo = true;
    let atual: NotasLigadas | null = null;
    setFalhou(false);
    fila = fila.then(async () => {
      try {
        let l = conta ? await ligarDaConta() : null;
        if (l && temNotasSemConta()) {
          const n = await levarParaAConta(l.notas).catch(() => 0);
          if (n > 0) setLevadas(n);
        }
        if (!l) l = await ligarSemConta();
        atual = l;
        if (vivo) setLigado(l);
        else await l.notas.fechar();
      } catch {
        if (vivo) setFalhou(true);
      }
    });
    return () => {
      vivo = false;
      setLigado(null);
      fila = fila.then(() => atual?.notas.fechar());
    };
  }, [carregando, conta?.id, usar, vezDasChaves]);

  // As chaves deste aparelho mudaram: abriram (o caderno estava sem elas, FB-0066), chegaram gerações novas (o que não abria
  // agora abre, FB-0070) ou o aparelho saiu da conta. Liga o caderno de novo.
  useEffect(() => {
    if (!conta || !ligado) return;
    const geracoes = chaves.geracoesDesteAparelho().size;
    return chaves.aoMudarChaves(() => {
      const ap = chaves.aparelhoParaDocumentos();
      const ligar = ligado.onde === 'sem-conta' ? ap !== null : ap === null || chaves.geracoesDesteAparelho().size !== geracoes;
      if (ligar) setVezDasChaves((n) => n + 1);
    });
  }, [conta?.id, ligado]);

  // FB-0070: o que veio da conta e não abriu aqui por falta de chave (o aviso pede a senha)
  const [faltaChave, setFaltaChave] = useState(false);
  useEffect(() => {
    setFaltaChave(semChave(ligado) > 0);
    return ligado?.aoRecusar?.(() => setFaltaChave(semChave(ligado) > 0));
  }, [ligado]);

  // os detalhes técnicos do feedback (sem texto nem chave): onde, as chaves, as gerações, as recusas, a rede
  useEffect(() => {
    definirDetalhesDoFeedback(() => diagnosticoDasNotas(ligado));
    return () => definirDetalhesDoFeedback(null);
  }, [ligado]);

  // grava o que estava esperando ao sair da página
  useEffect(() => {
    if (!ligado) return;
    const sair = () => void ligado.notas.descarregar();
    addEventListener('pagehide', sair);
    return () => removeEventListener('pagehide', sair);
  }, [ligado]);

  if (carregando && !entrada) return null;
  if (entrada || (!conta && !semConta)) {
    const abrir = () => {
      limparEntradaPedida();
      setEntrada(false);
    };
    return (
      <EntradaApp
        t={t}
        tr={tr}
        app="notas"
        logo={logo}
        nome={t('notas.nome')}
        descricao={t('notas.entrada.descricao')}
        podeCriar
        arquivos
        computador={computadorDoEkfrase()}
        aoEntrar={abrir}
        {...(conta ? { aoAbrir: abrir } : {})}
        outraForma={{
          icone: <IconeNotaNova tamanho={36} />,
          titulo: t('notas.entrada.sem-conta.titulo'),
          texto: t('notas.entrada.sem-conta.texto'),
          botao: t('notas.entrada.sem-conta.botao'),
          aoEscolher: () => {
            try {
              localStorage.setItem(SEM_CONTA, 'sim');
            } catch {
              // barrado: vale só nesta página
            }
            setSemConta(true);
            abrir();
          },
        }}
      />
    );
  }

  const onde = ligado?.onde;
  // com a conta e sem as chaves aqui (ou com chaves faltando), o aviso diz o que fazer e abre ali mesmo (FB-0066, FB-0070)
  const chavesAqui = conta && (onde === 'sem-conta' || faltaChave) ? (onde === 'sem-conta' ? 'sem-aparelho' : 'atualizar') : null;
  const aviso = chavesAqui ? (
    <div class="nt-aviso" role="note">
      <ChavesNesteAparelho t={t} idioma={tr.idioma()} motivo={chavesAqui} />
    </div>
  ) : onde && onde !== 'nuvem' ? (
    <p class="nt-aviso" role="note">
      {t(onde === 'aparelho' ? 'notas.aviso.aparelho' : 'notas.aviso.sem-conta')}
    </p>
  ) : null;

  return (
    <div class="casca">
      <header class="topo">
        <a class="marca" href={noApp('notas')}>
          <img src={logo} width={48} height={48} alt="" />
          <span>{t('notas.nome')}</span>
        </a>
        <AcoesTopo t={t} tr={tr} app="notas" passeio={jogo.sala('notas')} entrar aoSair={() => location.reload()} />
      </header>
      <main class="conteudo-notas">
        {levadas > 0 && (
          <p class="nt-aviso nt-aviso-ok" role="status">
            {t('notas.aviso.levadas', { count: levadas })}
          </p>
        )}
        {ligado ? (
          <TelaDasNotas t={t} idioma={tr.idioma()} notas={ligado.notas} vista={vista} ir={ir} aviso={aviso} linkDaIdeia={linkDaIdeia} />
        ) : falhou ? (
          <p class="ekf-erro" role="alert">
            {t('notas.erro.ligar')}
          </p>
        ) : (
          <p class="nt-abrindo" role="status">
            {t('notas.abrindo')}
          </p>
        )}
      </main>
      <RodapeEkfrase t={t} />
    </div>
  );
}
