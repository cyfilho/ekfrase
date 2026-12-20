// SPDX-License-Identifier: MPL-2.0

/**
 * O HALL do Writer no modo normal do site (o equivalente ao balcão da torre no modo jogo): para quem
 * já tem onde escrever (conta ou "sem conta"), os três caminhos — escrever na web, no computador, no
 * pendrive —, com as páginas do computador e do pendrive no mesmo visual. Para quem ainda não tem, o
 * hall é a tela inicial (`EntradaApp`, em `App.tsx`), com os mesmos cartões. No Writer OS, a engrenagem
 * do sistema fica no topo (Desligar sem voltar ao app).
 */
import { EntradaApp, computadorDoEkfrase } from '@ekfrase/interface';
import { casca, naCasca, noOS } from './computador/casca.ts';
import { BotaoSistema, SistemaForaDoApp } from './computador/SistemaOS.tsx';
import { IconePena } from './icones.tsx';
import logo from './img/logo-writer.png';
import { ir, sairDoHall } from './rotas.ts';
import { t, tr } from './textos.ts';
import { avisar } from './ui.tsx';

/**
 * O Writer no computador tem o botão do modo jogo: dentro do Motor (o novo Ekfrase, X12-5), ele traz a janela do castelo;
 * na casca de antes, o castelo não existe, e o botão avisa.
 */
export const passeioDoComputador = () => {
  if (casca?.abrirCastelo) void casca.abrirCastelo();
  else avisar(t('writer.passeio.casca'));
};

export function Hall() {
  return (
    <>
      <EntradaApp
        t={t}
        tr={tr}
        app="writer"
        semPasseio={noOS}
        {...(noOS ? { depoisNoTopo: <BotaoSistema /> } : {})}
        {...(naCasca && !noOS ? { aoPasseio: passeioDoComputador } : {})}
        logo={logo}
        nome={t(noOS ? 'writer.os.nome' : 'writer.nome')}
        descricao={t(naCasca ? 'writer.entrada.descricao_pc' : 'writer.entrada.descricao')}
        podeCriar
        arquivos
        computador={naCasca ? null : computadorDoEkfrase()}
        pendrive={naCasca ? null : { titulo: t('writer.entrada.os.titulo'), texto: t('writer.entrada.os.texto'), aoEscolher: () => ir({ tela: 'os' }) }}
        aoEntrar={() => undefined}
        emCasa={{
          icone: <IconePena tamanho={36} />,
          // no computador (o Ekfrase Desktop) não é "na web" nem "no navegador" (FB-0071)
          titulo: t(naCasca ? 'writer.inicio.pc.titulo' : 'writer.inicio.web.titulo'),
          texto: t(naCasca ? 'writer.inicio.pc.texto' : 'writer.inicio.web.texto'),
          botao: t('writer.inicio.web.botao'),
          aoEscolher: sairDoHall,
        }}
      />
      {noOS && <SistemaForaDoApp />}
    </>
  );
}
