// SPDX-License-Identifier: MPL-2.0

/**
 * A `PonteCasca` (`packages/writer-nucleo/src/casca.ts`) montada sobre um TRANSPORTE: o objeto
 * `window.ekfraseCasca` que o preload do Electron põe na página (o transporte é o `ipcRenderer`).
 * Os canais são os de `canais.ts`.
 */
import type { Bateria, DiscoUSB, ErroSistema, EscolhaEspelho, EscolhaNumLock, EstadoAtualizacoes, EstadoCasca, EstadoDeLevar, EstadoOS, InfoInstalacao, ListaDePasta, MetodoArmazem, ModoAtualizacoes, Mudanca, PassoInstalar, PonteAtualizacoes, PonteCasca, PonteSistema, RedeWifi, Cabo, Conectividade, FeedbackGuardado, RespostaArmazem, RespostaCasca, RespostaInstalar, RespostaSistema, ServidorConferido, SobreOS, TravasDoTeclado, VpnOS, RespostaVpn, NovaVpnEmpresa, ExtraVpn } from '@ekfrase/writer-nucleo';

export interface Transporte {
  /** Um pedido com resposta (o `ipcRenderer.invoke`). */
  pedir(canal: string, ...a: unknown[]): Promise<unknown>;
  /** Um pedido SÍNCRONO (o rascunho de emergência: a página pode estar fechando). */
  sincrono(canal: string, ...a: unknown[]): unknown;
  /** Um aviso sem resposta. */
  avisar(canal: string, ...a: unknown[]): void;
  /** O que o outro lado manda (`armazem:mudou`, `casca:fechar`, `os:brilho-mudou`, `os:instalar-passo`). */
  ouvir(canal: string, f: (...a: unknown[]) => void): void;
}

const cada = <F extends (...a: never[]) => void>(lista: Iterable<F>, ...a: Parameters<F>): void => {
  for (const f of [...lista]) {
    try {
      f(...a);
    } catch {
      // um ouvinte com defeito não derruba os outros
    }
  }
};

export function montarPonte(t: Transporte, info: { versao: string; plataforma: string; os: boolean; atualizacoes?: boolean; motor?: boolean }): PonteCasca {
  const pedir = <T>(canal: string, ...a: unknown[]): Promise<T> => t.pedir(canal, ...a) as Promise<T>;

  const ouvintes = new Map<string, Set<(m: Mudanca) => void>>();
  t.ouvir('armazem:mudou', (alca, m) => cada(ouvintes.get(String(alca)) ?? [], m as Mudanca));

  let aoFechar: (() => Promise<void>) | null = null;
  t.ouvir('casca:fechar', () => {
    const pronto = () => t.avisar('casca:pode-fechar');
    if (!aoFechar) return pronto();
    Promise.resolve()
      .then(() => aoFechar?.())
      .then(pronto, pronto);
  });

  // as teclas de brilho do notebook (Writer OS): o outro lado conta o brilho novo
  const ouvintesDoBrilho = new Set<(n: number) => void>();
  const ouvintesDasTravas = new Set<(x: TravasDoTeclado) => void>();
  t.ouvir('os:travas-mudaram', (x) => {
    if (x && typeof x === 'object') cada(ouvintesDasTravas, x as TravasDoTeclado);
  });
  t.ouvir('os:brilho-mudou', (n) => {
    if (typeof n === 'number' && Number.isFinite(n)) cada(ouvintesDoBrilho, n);
  });
  // o progresso da instalação no computador (PLANO §8c)
  const ouvintesDoInstalar = new Set<(passo: PassoInstalar, feito: number, total: number) => void>();
  t.ouvir('os:instalar-passo', (passo, feito, total) => {
    if (typeof passo === 'string') cada(ouvintesDoInstalar, passo as PassoInstalar, Number(feito) || 0, Number(total) || 0);
  });

  // as atualizações (DEC-P072): o andamento, pronta, erro
  const ouvintesDaAtualizacao = new Set<(e: EstadoAtualizacoes) => void>();
  t.ouvir('at:mudou', (e) => {
    if (e && typeof e === 'object') cada(ouvintesDaAtualizacao, e as EstadoAtualizacoes);
  });
  const ouvintesDeLevar = new Set<(e: EstadoDeLevar) => void>();
  t.ouvir('at:levar-mudou', (e) => {
    if (e && typeof e === 'object') cada(ouvintesDeLevar, e as EstadoDeLevar);
  });
  const atualizacoes: PonteAtualizacoes | undefined = info.atualizacoes
    ? {
        estado: () => pedir<EstadoAtualizacoes>('at:estado'),
        procurar: () => pedir<EstadoAtualizacoes>('at:procurar'),
        instalar: () => pedir<EstadoAtualizacoes>('at:instalar'),
        usarModo: (m: ModoAtualizacoes) => pedir<EstadoAtualizacoes>('at:modo', m === 'perguntar' ? 'perguntar' : 'automaticas'),
        // no computador, "Reiniciar agora" (U2); no Writer OS, "Reabrir agora" com o app novo (U3)
        reiniciar: () => pedir<void>('at:reiniciar'),
        ...(info.os
          ? {
              levar: {
                estado: () => pedir<EstadoDeLevar>('at:levar-estado'),
                comecar: (id: string) => pedir<EstadoDeLevar>('at:levar', String(id)),
                parar: () => pedir<EstadoDeLevar>('at:levar-parar'),
                aoMudar: (f: (e: EstadoDeLevar) => void) => {
                  ouvintesDeLevar.add(f);
                  return () => void ouvintesDeLevar.delete(f);
                },
              },
            }
          : {}),
        aoMudar: (f: (e: EstadoAtualizacoes) => void) => {
          ouvintesDaAtualizacao.add(f);
          return () => void ouvintesDaAtualizacao.delete(f);
        },
      }
    : undefined;

  const os: PonteSistema | undefined = info.os
    ? {
        estado: () => pedir<EstadoOS>('os:estado'),
        usarIdioma: (c: string) => pedir<EstadoOS>('os:idioma', String(c)),
        teclados: () => pedir<string[]>('os:teclados'),
        usarTeclado: (id: string) => pedir<{ estado: EstadoOS; reabrindo: boolean }>('os:teclado', String(id)),
        travas: () => pedir<TravasDoTeclado>('os:travas'),
        aoMudarTravas: (f: (x: TravasDoTeclado) => void) => {
          ouvintesDasTravas.add(f);
          return () => void ouvintesDasTravas.delete(f);
        },
        usarNumLock: (e: EscolhaNumLock) => pedir<EstadoOS>('os:num-lock', String(e)),
        salvarDiagnostico: (disco: string, teclas: string[]) => pedir<Awaited<ReturnType<PonteSistema['salvarDiagnostico']>>>('os:salvar-diagnostico', String(disco), Array.isArray(teclas) ? teclas.map(String) : []),
        fusos: () => pedir<string[]>('os:fusos'),
        usarFuso: (id: string) => pedir<EstadoOS>('os:fuso', String(id)),
        passarWifi: () => pedir<EstadoOS>('os:passar-wifi'),
        passarUso: () => pedir<EstadoOS>('os:passar-uso'),
        instalacao: () => pedir<InfoInstalacao>('os:instalacao'),
        instalar: (disco: string, levar: boolean, apagar?: string) => pedir<RespostaInstalar>('os:instalar', String(disco), levar === true, typeof apagar === 'string' ? apagar : null),
        aoPassoDaInstalacao: (f: (passo: PassoInstalar, feito: number, total: number) => void) => {
          ouvintesDoInstalar.add(f);
          return () => void ouvintesDoInstalar.delete(f);
        },
        redes: () => pedir<RedeWifi[]>('os:redes'),
        conectar: (ssid: string, senha: string | null) => pedir<RespostaSistema>('os:conectar', String(ssid), senha === null ? null : String(senha)),
        esquecer: (ssid: string) => pedir<void>('os:esquecer', String(ssid)),
        cabo: () => pedir<Cabo | null>('os:cabo'),
        conectarCabo: () => pedir<RespostaSistema>('os:conectar-cabo'),
        internet: () => pedir<Conectividade>('os:internet'),
        abrirPortal: () => pedir<Conectividade>('os:abrir-portal'),
        vpns: () => pedir<VpnOS[]>('os:vpns'),
        importarVpn: (arquivo: string, bytes: Uint8Array) => pedir<RespostaVpn>('os:importar-vpn', String(arquivo), bytes),
        adicionarVpnEmpresa: (nova: NovaVpnEmpresa) =>
          pedir<RespostaVpn>('os:adicionar-vpn-empresa', {
            protocolo: String(nova?.protocolo ?? ''),
            servidor: String(nova?.servidor ?? ''),
            usuario: String(nova?.usuario ?? ''),
            senha: String(nova?.senha ?? ''),
          }),
        ligarVpn: (nome: string, usuario?: string | null, senha?: string | null, extra?: ExtraVpn) =>
          pedir<RespostaVpn>('os:ligar-vpn', String(nome), typeof usuario === 'string' ? usuario : null, typeof senha === 'string' ? senha : null, {
            codigo: typeof extra?.codigo === 'string' ? extra.codigo : null,
            confiar: typeof extra?.confiar === 'string' ? extra.confiar : null,
          }),
        desligarVpn: (nome: string) => pedir<RespostaVpn>('os:desligar-vpn', String(nome)),
        esquecerVpn: (nome: string) => pedir<void>('os:esquecer-vpn', String(nome)),
        vpnSozinha: (nome: string, sim: boolean) => pedir<VpnOS[]>('os:vpn-sozinha', String(nome), sim === true),
        guardarFeedback: (f: Omit<FeedbackGuardado, 'id'>) => pedir<RespostaSistema>('os:feedback-guardar', f),
        feedbacksGuardados: () => pedir<FeedbackGuardado[]>('os:feedback-guardados'),
        apagarFeedback: (id: string) => pedir<void>('os:feedback-apagar', String(id)),
        bateria: () => pedir<Bateria | null>('os:bateria'),
        brilho: (passo?: number) => pedir<number | null>('os:brilho', typeof passo === 'number' ? passo : undefined),
        aoMudarBrilho: (f: (n: number) => void) => {
          ouvintesDoBrilho.add(f);
          return () => void ouvintesDoBrilho.delete(f);
        },
        discos: () => pedir<DiscoUSB[]>('os:discos'),
        guardarEm: (id: string) => pedir<RespostaCasca>('os:guardar-em', String(id)),
        guardarNaMemoria: () => pedir<RespostaCasca>('os:guardar-na-memoria'),
        ejetar: (id: string) => pedir<RespostaSistema>('os:ejetar', String(id)),
        abrirDisco: (id: string) => pedir<{ ok: true; raiz: string } | { ok: false; erro: ErroSistema }>('os:abrir-disco', String(id)),
        listar: (caminho: string, tipo?: 'vpn') => pedir<ListaDePasta>('os:listar', String(caminho), tipo === 'vpn' ? 'vpn' : null),
        lerArquivo: (caminho: string) => pedir<{ ok: true; bytes: Uint8Array } | { ok: false; erro: ErroSistema }>('os:ler-arquivo', String(caminho)),
        gravarArquivo: (pasta: string, nome: string, bytes: Uint8Array) =>
          pedir<{ ok: true; nome: string } | { ok: false; erro: ErroSistema }>('os:gravar-arquivo', String(pasta), String(nome), bytes),
        desligar: () => pedir<void>('os:desligar'),
        reiniciar: () => pedir<void>('os:reiniciar'),
        sobre: () => pedir<SobreOS>('os:sobre'),
      }
    : undefined;

  return {
    versao: info.versao,
    plataforma: info.plataforma,
    ...(info.motor ? { motor: true, abrirCastelo: () => pedir<boolean>('motor:casa') } : {}),
    estado: () => pedir<EstadoCasca>('casca:estado'),
    escolherPasta: () => pedir<string | null>('casca:escolher-pasta'),
    usarPasta: (c: string) => pedir<RespostaCasca>('casca:usar-pasta', String(c)),
    criarSenha: (s: string) => pedir<RespostaCasca>('casca:criar-senha', String(s)),
    abrir: (s: string) => pedir<RespostaCasca>('casca:abrir', String(s)),
    trancar: () => pedir<EstadoCasca>('casca:trancar'),
    esquecerSenha: () => pedir<RespostaCasca>('casca:esquecer-senha'),
    responderEspelho: (r: EscolhaEspelho) => pedir<EstadoCasca>('casca:espelho', String(r)),
    armazem: {
      abrir: (dono: string) => pedir<string>('armazem:abrir', String(dono)),
      chamar: (alca: string, metodo: MetodoArmazem, args: unknown[]) => pedir<RespostaArmazem>('armazem:chamar', String(alca), String(metodo), args),
      aoMudar: (alca: string, f: (m: Mudanca) => void) => {
        const lista = ouvintes.get(alca) ?? new Set();
        lista.add(f);
        ouvintes.set(alca, lista);
        return () => {
          lista.delete(f);
          if (!lista.size) ouvintes.delete(alca);
        };
      },
      fechar: (alca: string) => {
        ouvintes.delete(alca);
        t.avisar('armazem:fechar', String(alca));
      },
      apagar: (dono: string) => pedir<void>('armazem:apagar', String(dono)),
    },
    docs: {
      abrir: (pessoa: string) => pedir<string>('docs:abrir', String(pessoa)),
      chamar: (alca: string, metodo: string, args: unknown[]) => pedir<unknown>('docs:chamar', String(alca), String(metodo), args),
      apagar: (pessoa: string) => pedir<void>('docs:apagar', String(pessoa)),
      espelhar: (pessoa: string, dono: string, estante: string) => pedir<void>('docs:espelhar', String(pessoa), String(dono), String(estante)),
      fechar: (alca: string) => t.avisar('docs:fechar', String(alca)),
    },
    rascunhos: {
      por: (chave: string, valor: string) => t.sincrono('rascunho:por', String(chave), String(valor)) === true,
      tirar: (chave: string) => void t.sincrono('rascunho:tirar', String(chave)),
      todos: () => (t.sincrono('rascunho:todos') ?? {}) as Record<string, string>,
    },
    conferirServidor: (endereco: string) => pedir<ServidorConferido>('servidor:conferir', String(endereco)),
    usarServidor: (base: string | null) => pedir<void>('servidor:usar', base === null ? null : String(base)),
    aoFechar: (f: () => Promise<void>) => {
      aoFechar = typeof f === 'function' ? f : null;
    },
    ...(os ? { os } : {}),
    ...(atualizacoes ? { atualizacoes } : {}),
  };
}

/** Arrastar um arquivo para a janela não abre o arquivo (só um campo de arquivo aceita). */
export function segurarArrastar(): void {
  const aceitaArquivo = (alvo: EventTarget | null): boolean => alvo instanceof HTMLInputElement && alvo.type === 'file';
  addEventListener(
    'dragover',
    (e) => {
      if (aceitaArquivo(e.target)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    },
    true,
  );
  addEventListener(
    'drop',
    (e) => {
      if (!aceitaArquivo(e.target)) e.preventDefault();
    },
    true,
  );
}
