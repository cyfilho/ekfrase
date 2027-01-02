// SPDX-License-Identifier: MPL-2.0

import './interface.css';
import { iniciarVisitas } from './visitas.ts';

export { BotaoTema } from './BotaoTema.tsx';
export { SeletorIdioma } from './SeletorIdioma.tsx';
export { Menu } from './Menu.tsx';
export { Janela } from './Janela.tsx';
export { BotaoFeedback, definirDetalhesDoFeedback } from './Feedback.tsx';
export { BarraDaSenha, FormConta, FormRedefinir, chaveDoErro, definirAntesDoEntrar, textoDoErro, type ModoConta } from './Conta.tsx';
export { ConfirmarEmail, PassosDoCadastro, TelaDoCadastro, erroDoCadastro } from './Cadastro.tsx';
export { TelaDoKit } from './Kit.tsx';
export { ChavesDaConta, ChavesNesteAparelho, CofreTrancado, mostrarKit, mostrarSituacao } from './Chaves.tsx';
export { ApagarEspaco, FaixaDeConflitos, Lixeira, ResolverConflitos, type CicloNasTelas, type DadosDoCicloNasTelas, type OpcoesDosConflitos } from './Ciclo.tsx';
export type { NomesDoCiclo } from './ciclo-textos.ts';
export { chaveDoPorque, conferirRede, RedeEAparelhos, type OpcoesDaRede } from './Rede.tsx';
export { abrirPorMidia, ligarSincroniaPorMidia, SecaoDaMidia } from './abrir-por-midia.tsx';
export { PluginsDaConta } from './Plugins.tsx';
export { aoMudarPlugins, CHAVE_DOS_PLUGINS, desinstalarPlugin, guardarPlugin, ligarPluginsGuardados, pluginsInstalados, tirarPermissao, type PluginInstalado } from './plugins.ts';
export { ambienteFechado, definirAmbienteFechado } from './ambiente.ts';
export { abertoComoApp, ehCelular, ligarAppNoCelular, type OpcoesDoAppNoCelular } from './celular.ts';
export { BotaoInstalar, FaixaInstalar } from './InstalarNoCelular.tsx';
export { AvisoBeta, SeloBeta } from './Beta.tsx';
export { RodapeEkfrase } from './Rodape.tsx';
export { PaginaApp, type PaginaAppProps } from './PaginaApp.tsx';
export { EntradaApp, type EntradaAppProps } from './EntradaApp.tsx';
export { AcoesTopo, BotaoConta, BotaoPasseio, TopoEkfrase, useConta, useFoto, useOferece, type AcoesTopoProps } from './Topo.tsx';
export { LINKS } from './config.ts';
export { chegouAgora, entradaPedida, limparEntradaPedida, gravarPasseio, passeioEscolhido, voltarAoModoDoApp, type T } from './tipos.ts';
export * from './enderecos.ts';
export { ouvirDesde } from './ouvir-desde.ts';
export * from './motor.ts';
export { definirServidorDeAgora, type ServidorDeAgora } from './servidor-de-agora.ts';
export { MenuDoDesktop, abrirMenuDoDesktop, definirAppsDoDesktop, definirAtualizacoesDoDesktop, type ParteDoDesktop } from './MenuDoDesktop.tsx';
export * as ponte from './ponte.ts';
export * as chaves from './chaves.ts';
export * as acervo from './acervo.ts';
export type { ArquivoOfflineDoLivro, ClasseCdd, ColecaoLivro, FormatoLivro, Livro } from './acervo.ts';
export type { Avatar, Conta, Documento, ItemInventario, Perfil } from './ponte.ts';
export * from './icones.tsx';
export { CHAVE_NAO_CONTAR, marcarNaoContar, naoContarEsteNavegador, paginaDe } from './visitas.ts';

// P2: toda página do site que usa a casca comum conta a visita (sem cookie; `visitas.ts`).
iniciarVisitas();
