// SPDX-License-Identifier: MPL-2.0

import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-700.css';
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/atkinson-hyperlegible-next/latin-400.css';
import '@fontsource/atkinson-hyperlegible-next/latin-400-italic.css';
import '@fontsource/atkinson-hyperlegible-next/latin-700.css';
import '@fontsource/atkinson-hyperlegible-next/latin-700-italic.css';
import '@ekfrase/nucleo/estilo/tokens.css';
import '@ekfrase/nucleo/estilo/base.css';
import './tema.css';
import './app.css';
import { aplicarTema, iniciarIdioma, temaAtual } from '@ekfrase/nucleo';
import { capturarLinks, chegouAgora, entradaPedida, ligarAppNoCelular, ligarSincroniaPorMidia, linksDoApp, migrarHashAntigo } from '@ekfrase/interface';
import { render } from 'preact';
import { App } from './App.tsx';
import { t, tr } from './textos.ts';

// instalar no celular (DEC-P092): antes de tudo, porque aberto pelo ícone na entrada ele vai direto ao app
ligarAppNoCelular({ app: 'notas', base: import.meta.env.BASE_URL, producao: import.meta.env.PROD, idioma: () => tr.idioma(), aoTrocarIdioma: (f) => tr.aoTrocar(f) });
// marca a visita já ao abrir (ir do castelo para cá não conta como chegar por link direto)
chegouAgora();
// o sinal `?inicio` (o botão do modo jogo) é lido e apagado do endereço
entradaPedida();
migrarHashAntigo('notas');
capturarLinks(linksDoApp('notas'));
iniciarIdioma(tr);
aplicarTema(temaAtual());
ligarSincroniaPorMidia(t);
render(<App />, document.getElementById('app')!);
