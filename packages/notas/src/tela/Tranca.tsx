// SPDX-License-Identifier: MPL-2.0

/**
 * A SENHA DAS NOTAS TRANCADAS (P5; `docs/notas/PLANO.md` §10.3): criar (com o aviso de que esquecer a senha perde as
 * trancadas), abrir, trocar e fechar. A senha é uma só para todas as trancadas e não é a da conta. O Argon2id leva uns
 * segundos: a barra "Protegendo a sua senha" da casca comum mostra o andamento.
 */
import { BarraDaSenha } from '@ekfrase/interface/Conta.tsx';
import { Janela } from '@ekfrase/interface/Janela.tsx';
import type { T } from '@ekfrase/interface/tipos.ts';
import { useState } from 'preact/hooks';
import type { NotasNoNucleo } from '../caderno.ts';

export type ModoDaSenha = 'criar' | 'abrir' | 'trocar';

/** O formulário da senha (sem moldura): a janela e a nota trancada fechada usam. */
export function FormDaSenha({ t, notas, modo, aoPronto }: { t: T; notas: NotasNoNucleo; modo: ModoDaSenha; aoPronto: () => void }) {
  const [erro, setErro] = useState<string | null>(null);
  const [progresso, setProgresso] = useState<number | null>(null);
  const ocupado = progresso !== null;

  const enviar = async (e: Event) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const senha = String(f.get('senha') ?? '');
    const nova = String(f.get('nova') ?? '');
    const repetir = String(f.get('repetir') ?? '');
    setErro(null);
    if (!senha) return setErro(t('notas.tranca.erro.vazia'));
    if (modo === 'criar' && senha !== repetir) return setErro(t('notas.tranca.erro.diferentes'));
    if (modo === 'criar' && f.get('entendi') !== 'sim') return setErro(t('notas.tranca.erro.entendi'));
    if (modo === 'trocar' && (!nova || nova !== repetir)) return setErro(t(nova ? 'notas.tranca.erro.diferentes' : 'notas.tranca.erro.vazia'));
    setProgresso(0);
    const opcoes = { aoProgredir: (x: number) => setProgresso(x) };
    try {
      if (modo === 'criar') await notas.criarSenha(senha, opcoes);
      else if (modo === 'abrir') {
        if (!(await notas.abrirTranca(senha, opcoes))) return setErro(t('notas.tranca.erro.errada'));
      } else if (!(await notas.trocarSenha(senha, nova, opcoes))) return setErro(t('notas.tranca.erro.errada'));
      aoPronto();
    } catch {
      setErro(t('notas.erro.geral'));
    } finally {
      setProgresso(null);
    }
  };

  return (
    <form class="ekf-form nt-senha" onSubmit={enviar}>
      {modo === 'criar' && (
        <p class="nt-aviso-forte" role="note">
          {t('notas.tranca.aviso')}
        </p>
      )}
      {modo === 'abrir' && <p>{t('notas.tranca.abrir.texto')}</p>}
      <label class="ekf-campo">
        {t(modo === 'trocar' ? 'notas.tranca.atual' : 'notas.tranca.senha')}
        <input type="password" name="senha" autocomplete={modo === 'criar' ? 'new-password' : 'current-password'} required disabled={ocupado} />
      </label>
      {modo === 'trocar' && (
        <label class="ekf-campo">
          {t('notas.tranca.nova')}
          <input type="password" name="nova" autocomplete="new-password" required disabled={ocupado} />
        </label>
      )}
      {modo !== 'abrir' && (
        <label class="ekf-campo">
          {t('notas.tranca.repetir')}
          <input type="password" name="repetir" autocomplete="new-password" required disabled={ocupado} />
        </label>
      )}
      {modo === 'criar' && (
        <label class="nt-marcar">
          <input type="checkbox" name="entendi" value="sim" disabled={ocupado} />
          {t('notas.tranca.entendi')}
        </label>
      )}
      <BarraDaSenha t={t} fracao={progresso} />
      {erro && (
        <p class="ekf-erro" role="alert">
          {erro}
        </p>
      )}
      <div class="ekf-linha">
        <button type="submit" class="ekf-botao principal" disabled={ocupado} aria-busy={ocupado}>
          {t(`notas.tranca.${modo}.botao`)}
        </button>
      </div>
    </form>
  );
}

/** A janela da senha. */
export function JanelaDaSenha({ t, notas, modo, fechar, aoPronto }: { t: T; notas: NotasNoNucleo; modo: ModoDaSenha; fechar: () => void; aoPronto: () => void }) {
  return (
    <Janela titulo={t(`notas.tranca.${modo}.titulo`)} t={t} fechar={fechar}>
      <FormDaSenha
        t={t}
        notas={notas}
        modo={modo}
        aoPronto={() => {
          fechar();
          aoPronto();
        }}
      />
    </Janela>
  );
}
