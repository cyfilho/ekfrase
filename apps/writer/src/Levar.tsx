// SPDX-License-Identifier: MPL-2.0

/**
 * "Textos deste aparelho" (W-LEVAR): o que está aqui sem conta e a conta não tem. A janela diz o nome de cada texto e de onde ele veio, conta
 * o que aconteceu com cada um DENTRO dela (o recado do canto some em segundos), e separa o que a pessoa apagou na conta: esse só sai daqui, ou
 * volta para a conta, se ela mandar.
 */
import type { ComoFoi, TextoDaqui } from '@ekfrase/writer-nucleo/nucleo';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useEstadoCasca } from './computador/casca.ts';
import { apagarLocal, levarLocais, naoPerguntarDeNovo, textosLocais, trazerLocal, useSessao } from './estado.ts';
import { palavras, t } from './textos.ts';
import { avisar, Camada, confirmar } from './ui.tsx';

const LEMBRANCA = 'ekfrase.writer.levar';

/** A janela já se abriu sozinha nesta visita para esta conta? */
export function jaPerguntouDeLevar(dono: string): boolean {
  try {
    return sessionStorage.getItem(LEMBRANCA) === dono;
  } catch {
    return false; // sem sessionStorage: pergunta
  }
}

function lembrar(dono: string): void {
  try {
    sessionStorage.setItem(LEMBRANCA, dono);
  } catch {
    // sem sessionStorage: pergunta de novo na próxima visita
  }
}

const nomeDe = (x: TextoDaqui): string => x.titulo || t('writer.levar.sem-titulo');

function Lista({ titulo, textos, teste }: { titulo: string; textos: readonly TextoDaqui[]; teste: string }) {
  if (textos.length === 0) return null;
  return (
    <>
      <p>{titulo}</p>
      <ul class="levar-lista" data-teste={teste}>
        {textos.map((x) => (
          <li key={x.id}>
            <strong>{nomeDe(x)}</strong> <span class="suave">{x.tipo === 'ideia' ? t('writer.levar.ideia') : palavras(x.palavras)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Levar({ fechar }: { fechar: () => void }) {
  const s = useSessao();
  const casca = useEstadoCasca();
  const [textos, setTextos] = useState<readonly TextoDaqui[] | null>(null);
  const [falhas, setFalhas] = useState<ReadonlyMap<string, ComoFoi>>(new Map());
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const recado = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let vivo = true;
    void textosLocais(s).then((x) => vivo && setTextos(x.textos));
    return () => {
      vivo = false;
    };
  }, [s]);

  // a janela se abre antes de a lista chegar: o foco vai para "Levar" quando o botão existe
  const chegou = textos !== null;
  useEffect(() => {
    if (chegou && document.activeElement?.closest('[data-teste="levar"]')) document.querySelector<HTMLElement>('[data-teste="levar-sim"]')?.focus();
  }, [chegou]);

  const sair = () => {
    lembrar(s.dono);
    fechar();
  };

  /** Uma ação de cada vez. O que ela diz fica na janela, com o foco (o botão que a pessoa apertou pode ter sumido). */
  const fazer = async (dizer: string, f: () => Promise<string | null>) => {
    if (ocupado) return;
    setErro(null);
    setOcupado(dizer);
    let e: string | null;
    try {
      e = await f();
    } catch {
      e = t('writer.levar.erro');
    }
    const x = await textosLocais(s);
    setTextos(x.textos);
    setOcupado(null);
    setErro(e);
    if (!e && x.textos.length === 0) return sair();
    setTimeout(() => recado.current?.focus(), 0);
  };

  const levar = () =>
    fazer(t('writer.levar.levando'), async () => {
      const r = await levarLocais(s, (x, i, n) => setOcupado(t('writer.levar.levando-uma', { titulo: nomeDe(x), i, n })));
      if (!r) return t(s.soMemoria ? 'writer.levar.so-memoria' : 'writer.levar.abrindo');
      if (!r.feito) return t('writer.levar.sem-rede');
      const ruins = new Map(r.textos.filter((x) => x.como === 'nao-baixou' || x.como === 'nao-coube').map((x) => [x.texto.id, x.como]));
      setFalhas(ruins);
      const foram = r.textos.filter((x) => x.como === 'levado').map((x) => nomeDe(x.texto));
      if (foram.length > 0) avisar(t('writer.levar.foram', { titulos: foram.join(', ') }));
      return ruins.size > 0 ? t('writer.levar.ficaram') : null;
    });

  const trazer = (x: TextoDaqui) =>
    fazer(t('writer.levar.trazendo', { titulo: nomeDe(x) }), async () => {
      const como = await trazerLocal(s, x.id);
      if (como === 'levado') {
        avisar(t('writer.levar.voltou', { titulo: nomeDe(x) }));
        return null;
      }
      return t(como === 'sem-rede' || como === 'nao-baixou' ? 'writer.levar.sem-rede' : 'writer.levar.nao-voltou', { titulo: nomeDe(x) });
    });

  /** Na casca há também a cópia `.md`, que é texto aberto: a pergunta diz o que acontece com ela. */
  const perguntaDeApagar = (titulo: string): string => {
    if (!casca) return t('writer.levar.apagar-pergunta', { titulo });
    if (casca.espelho === 'sim' || casca.espelho === 'sempre') return t('writer.levar.apagar-pergunta.md', { titulo });
    return t('writer.levar.apagar-pergunta.md-fica', { titulo, pasta: casca.pastaEspelho ?? casca.pasta ?? '' });
  };

  const apagar = async (x: TextoDaqui) => {
    if (!(await confirmar(perguntaDeApagar(nomeDe(x)), t('writer.levar.apagar'), true))) return;
    await fazer(t('writer.levar.apagando', { titulo: nomeDe(x) }), async () => ((await apagarLocal(s, x.id)) ? null : t('writer.levar.nao-apagou', { titulo: nomeDe(x) })));
  };

  const paraLevar = (textos ?? []).filter((x) => x.situacao === 'levar' && !falhas.has(x.id));
  const ficaram = (textos ?? []).filter((x) => x.situacao === 'levar' && falhas.has(x.id));
  const apagadas = (textos ?? []).filter((x) => x.situacao === 'apagada' || x.situacao === 'parte');
  const nome = s.conta?.nome ?? '';

  const linha = (x: TextoDaqui, porque: string, comApagar: boolean, botao: string) => (
    <li key={x.id} class="levar-linha" data-teste="levar-linha">
      <p>
        <strong>{nomeDe(x)}</strong> <span class="suave">{porque}</span>
      </p>
      <div class="acoes-linha">
        {comApagar && (
          <button type="button" class="botao pequeno" disabled={ocupado !== null} onClick={() => void apagar(x)} data-teste="levar-apagar">
            {t('writer.levar.apagar')}
          </button>
        )}
        <button type="button" class="botao pequeno" disabled={ocupado !== null} onClick={() => void trazer(x)} data-teste="levar-trazer">
          {botao}
        </button>
      </div>
    </li>
  );

  return (
    <Camada titulo={t('writer.levar.titulo')} fechar={sair} teste="levar">
      {textos === null && <p>{t('writer.carregando')}</p>}
      {textos?.length === 0 && !ocupado && <p data-teste="levar-nada">{t(s.nucleo ? 'writer.levar.nada' : 'writer.levar.abrindo')}</p>}
      <Lista titulo={t('writer.levar.sem-conta')} textos={paraLevar.filter((x) => !x.copia)} teste="levar-sem-conta" />
      <Lista titulo={t('writer.levar.copias')} textos={paraLevar.filter((x) => x.copia)} teste="levar-copias" />
      {paraLevar.length > 0 && <p>{t('writer.levar.pergunta', { nome })}</p>}
      {ocupado && (
        <p role="status" data-teste="levar-andamento">
          {ocupado}
        </p>
      )}
      <p ref={recado} tabIndex={-1} role="alert" class={erro ? 'erro' : 'levar-recado'} data-teste="levar-erro">
        {erro ?? ''}
      </p>
      {ficaram.length > 0 && (
        <ul class="levar-lista" data-teste="levar-ficaram">
          {ficaram.map((x) => linha(x, t(falhas.get(x.id) === 'nao-baixou' ? 'writer.levar.nao-baixou' : 'writer.levar.nao-coube'), false, t('writer.levar.como-nova')))}
        </ul>
      )}
      {apagadas.length > 0 && (
        <ul class="levar-lista" data-teste="levar-apagadas">
          {apagadas.map((x) => linha(x, t(x.situacao === 'parte' ? 'writer.levar.apagada-parte' : 'writer.levar.apagada'), true, t('writer.levar.trazer')))}
        </ul>
      )}
      <div class="acoes-linha">
        {paraLevar.length > 0 && (
          <button
            type="button"
            class="botao"
            disabled={ocupado !== null}
            onClick={() => void naoPerguntarDeNovo(s, paraLevar.map((x) => x.id)).then(sair)}
            data-teste="levar-nunca"
          >
            {t('writer.levar.nunca')}
          </button>
        )}
        <button type="button" class="botao" onClick={sair} data-teste="levar-nao">
          {t(paraLevar.length > 0 ? 'writer.levar.nao' : 'writer.levar.fechar')}
        </button>
        {paraLevar.length > 0 && (
          <button type="button" class="botao principal" disabled={ocupado !== null} aria-busy={ocupado !== null} onClick={() => void levar()} data-foco-inicial data-teste="levar-sim">
            {t('writer.levar.botao')}
          </button>
        )}
      </div>
    </Camada>
  );
}
