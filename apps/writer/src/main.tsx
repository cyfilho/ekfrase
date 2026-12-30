// SPDX-License-Identifier: MPL-2.0

import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-700.css';
import '@fontsource/cormorant-garamond/latin-600-italic.css';
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/atkinson-hyperlegible-next/latin-400.css';
import '@fontsource/atkinson-hyperlegible-next/latin-400-italic.css';
import '@fontsource/atkinson-hyperlegible-next/latin-700.css';
import '@fontsource/atkinson-hyperlegible-next/latin-700-italic.css';
import '@ekfrase/nucleo/estilo/tokens.css';
import '@ekfrase/nucleo/estilo/base.css';
import './tema.css';
import './writer.css';
import { aplicarTema, definirTemaPadrao, iniciarIdioma, temaAtual } from '@ekfrase/nucleo';
import { ponte, capturarLinks, chegouAgora, definirDetalhesDoFeedback, entradaDoApp, entradaPedida, ligarAppNoCelular, ligarSincroniaPorMidia, linksDoApp, migrarHashAntigo, noApp, paginaDoApp, partesDoEndereco } from '@ekfrase/interface';
import { render } from 'preact';
import { App } from './App.tsx';
import { docsDaCasca, naCasca, noOS, sistemaOS } from './computador/casca.ts';
import { textoDoDiagnostico } from './diagnostico.ts';
import { guardarConviteDoEndereco } from './nucleo.ts';
import { t, tr } from './textos.ts';

// instalar no celular e abrir sem internet (DEC-P092): antes de tudo, porque aberto pelo ícone na entrada ele vai direto ao
// app; o service worker só existe no build
ligarAppNoCelular({ app: 'writer', base: import.meta.env.BASE_URL, producao: import.meta.env.PROD, idioma: () => tr.idioma(), aoTrocarIdioma: (f) => tr.aoTrocar(f) });
// marca a visita já ao abrir (ir do castelo para cá não conta como chegar por link direto)
chegouAgora();
// o fragmento # de um convite vai na hora para a sessionStorage (nunca ao servidor nem ao histórico)
guardarConviteDoEndereco();
// o sinal `?inicio` (o botão do modo jogo) é lido e apagado do endereço
if (!naCasca) entradaPedida();
// dentro da casca a janela abre em app://writer/writer/ (o mesmo caminho do site), mas o app abre direto na estante
if (naCasca && !location.hash && (partesDoEndereco('writer') ?? []).length === 0) history.replaceState(null, '', noApp('writer') + location.search);
// os endereços de antes de 18/11/2026 (`/writer/#/ideias`) viram os novos, sem recarregar
migrarHashAntigo('writer', (resto) => {
  const [tela = ''] = resto.split('/');
  if (tela === 'inicio') return entradaDoApp('writer');
  if (tela === 'computador' || tela === 'os') return paginaDoApp('writer', tela);
  return noApp('writer', resto);
});
// os <a href="/writer/..."> trocam de tela sem recarregar
capturarLinks(linksDoApp('writer'));
iniciarIdioma(tr);
definirDetalhesDoFeedback(() => textoDoDiagnostico() || null);
// Writer OS: feedback sem internet fica em `Ekfrase Writer/feedbacks` e vai sozinho quando a internet volta
if (sistemaOS) {
  const os = sistemaOS;
  ponte.usarFilaDeFeedback({
    guardar: async (campos, arquivos) => (await os.guardarFeedback({ campos, arquivos })).ok,
    listar: () => os.feedbacksGuardados(),
    apagar: (id) => os.apagarFeedback(id),
  });
}
if (noOS) definirTemaPadrao('escuro'); // Writer OS: sempre começa no noturno (pedido do Alcy, 20/11/2026)
aplicarTema(temaAtual());
// a casca de antes (sem os documentos do núcleo) não tem o que trocar
if (!naCasca || docsDaCasca) ligarSincroniaPorMidia(t);
render(<App />, document.getElementById('app')!);
