// SPDX-License-Identifier: MPL-2.0

import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-700.css';
import '@fontsource/cormorant-garamond/latin-600-italic.css';
import '@fontsource/cinzel/latin-700.css';
// o grego (a Poética): a Cormorant não tem; o navegador só baixa quando aparece grego na página
import '@fontsource/gfs-didot/greek-400.css';
import '@fontsource/gfs-didot/greek-ext-400.css';
import '@fontsource/atkinson-hyperlegible-next/latin-400.css';
import '@fontsource/atkinson-hyperlegible-next/latin-700.css';
import '@ekfrase/nucleo/estilo/tokens.css';
import '@ekfrase/nucleo/estilo/base.css';
import './tema.css';
import './biblioteca.css';
import './mil-noites/mil-noites.css';
import './grimorio/grimorio.css';
import { aplicarTema, iniciarIdioma, temaAtual } from '@ekfrase/nucleo';
import { capturarLinks, chegouAgora, definirDetalhesDoFeedback, ligarAppNoCelular, ligarSincroniaPorMidia, linksDoApp, migrarHashAntigo } from '@ekfrase/interface';
import { render } from 'preact';
import { App } from './App.tsx';
import { textoDoDiagnostico } from './diagnostico.ts';
import { t, tr } from './textos.ts';

// marca a visita já ao abrir (ir do castelo para cá não conta como chegar por link direto)
// instalar no celular (DEC-P092): antes de tudo, porque aberto pelo ícone na entrada ele vai direto ao app
ligarAppNoCelular({ app: 'biblioteca', base: import.meta.env.BASE_URL, producao: import.meta.env.PROD, idioma: () => tr.idioma(), aoTrocarIdioma: (f) => tr.aoTrocar(f) });
migrarHashAntigo('biblioteca');
capturarLinks(linksDoApp('biblioteca'));
chegouAgora();
// o diagnóstico do núcleo (RA-5/B4) vai junto no feedback
definirDetalhesDoFeedback(textoDoDiagnostico);
iniciarIdioma(tr);
aplicarTema(temaAtual());
ligarSincroniaPorMidia(t);
render(<App />, document.getElementById('app')!);
