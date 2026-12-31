// SPDX-License-Identifier: MPL-2.0

/**
 * "ATUALIZAR OUTRO WRITER OS" (30/12/2026; docs/ATUALIZACOES.md §9): na parte Atualizações do Writer OS, cada disco USB ligado
 * com o botão que grava nele a última versão, o andamento e, no fim, Ejetar. Quem grava é a casca (`levar-os.ts`).
 */
import type { DiscoUSB, EstadoDeLevar } from '@ekfrase/writer-nucleo';
import { useEffect, useState } from 'preact/hooks';
import { t } from '../textos.ts';
import { atualizacoesDaCasca } from './Atualizacoes.tsx';
import { sistemaOS } from './casca.ts';

const os = sistemaOS as NonNullable<typeof sistemaOS>;

export function LevarAOutroWriterOS({ discos, reler, recado }: { discos: DiscoUSB[] | null; reler: () => void; recado: (texto: string) => void }) {
  const levar = atualizacoesDaCasca?.levar;
  const [e, setE] = useState<EstadoDeLevar | null>(null);
  useEffect(() => {
    if (!levar) return undefined;
    void levar.estado().then(setE);
    return levar.aoMudar(setE);
  }, []);
  if (!levar || !e) return null;
  const levando = e.situacao === 'levando';
  const pct = e.total > 0 ? Math.min(100, Math.floor((e.feito / e.total) * 100)) : 0;
  const nomeDe = (d: DiscoUSB | undefined): string => d?.rotulo || d?.nome || 'USB';
  const nome = nomeDe(discos?.find((d) => d.id === e.disco));
  const situacao = e.situacao === 'erro' ? t(`writer.atualizacoes.levar.erro.${e.erro ?? 'falhou'}`) : levando && !e.versao ? t('writer.atualizacoes.levar.procurando') : t(`writer.atualizacoes.levar.${e.situacao}`, { nome, versao: e.versao ?? '', pct });
  const ejetar = async (d: DiscoUSB, botao: HTMLElement) => {
    const vizinho = botao.previousElementSibling as HTMLElement | null;
    const r = await os.ejetar(d.id);
    recado(r.ok ? t('writer.os.discos.pode-tirar', { nome: nomeDe(d) }) : t(`writer.os.discos.erro.${r.erro}`));
    // o Ejetar some com o disco solto: o foco vai ao botão ao lado, senão o Esc não acha a tela
    if (r.ok) vizinho?.focus();
    reler();
  };
  return (
    <section class="secao-os" data-teste="os-levar" aria-label={t('writer.atualizacoes.levar.titulo')}>
      <h3 class="titulo-atualizacoes">{t('writer.atualizacoes.levar.titulo')}</h3>
      <p class="dica">{t('writer.atualizacoes.levar.texto')}</p>
      {discos && !discos.length && <p class="dica">{t('writer.os.onde.sem-disco')}</p>}
      {(discos ?? []).map((d) => {
        const neste = levando && e.disco === d.id;
        return (
          <div class="linha-rede" key={d.id}>
            <span>{nomeDe(d)}</span>
            {/* um botão só, que vira "Parar" enquanto grava: o foco não se perde nele */}
            <button type="button" class="botao pequeno" aria-disabled={levando && !neste} onClick={() => (neste ? void levar.parar() : levando ? undefined : void levar.comecar(d.id).then(setE))} data-teste={neste ? 'os-levar-parar' : 'os-levar-gravar'}>
              {t(neste ? 'writer.atualizacoes.levar.parar' : 'writer.atualizacoes.levar.gravar')}
            </button>
            {e.situacao === 'pronto' && e.disco === d.id && d.montado && (
              <button type="button" class="botao pequeno" onClick={(ev) => void ejetar(d, ev.currentTarget)} data-teste="os-levar-ejetar">
                {t('writer.os.discos.ejetar')}
              </button>
            )}
          </div>
        );
      })}
      {e.situacao !== 'parado' && (
        <p role="status" data-teste={`os-levar-${e.situacao}`}>
          {situacao}
        </p>
      )}
      {levando && e.total > 0 && <progress max={100} value={pct} aria-label={situacao} />}
    </section>
  );
}
