; SPDX-License-Identifier: MPL-2.0
;
; O instalador do Ekfrase Desktop com a cara do Ekfrase (D4, pedido do Alcy em 23/12/2026). O electron-builder lê este
; arquivo sozinho (nsis.include no electron-builder.yml) antes do resto do instalador.
;
; - Os textos da página de boas-vindas e da última página, no instalador e no desinstalador, em pt-BR e en. 1046 e 1033
;   são o português do Brasil e o inglês (os mesmos números que o electron-builder usa nos textos dele). Nada de texto
;   fixo do NSIS no meio: o "Clique em ... para continuar" é o $_CLICK, que o NSIS escreve no idioma da página.
; - Desinstalar o Ekfrase Desktop tira os atalhos "Ekfrase <app>" que o Motor criou para cada app (sistema/motor/src/
;   atalhos.ts), pelos nomes fixos, de quem desinstala (o customUnInstall, no fim). Atualizar (o --updated) não tira nada.
;
; Os warnings do NSIS são erros (-WX): tudo o que só o instalador ou só o desinstalador usa fica dentro do !ifdef dele.

!ifndef BUILD_UNINSTALLER

  LangString ekfBoasVindasTitulo 1046 "Boas-vindas ao Ekfrase Desktop"
  LangString ekfBoasVindasTitulo 1033 "Welcome to Ekfrase Desktop"
  LangString ekfBoasVindasTexto 1046 "O Ekfrase Desktop instala os apps da família Ekfrase neste computador e abre cada um numa janela própria. Tudo funciona sem internet, e o que você cria fica guardado aqui.$\r$\n$\r$\nO Ekfrase Desktop fica disponível para todas as pessoas que usam este computador. Por isso o Windows pediu a autorização de administrador. Os apps e os dados de cada pessoa ficam no perfil dela.$\r$\n$\r$\n$_CLICK"
  LangString ekfBoasVindasTexto 1033 "Ekfrase Desktop installs the apps of the Ekfrase family on this computer and opens each one in its own window. Everything works offline, and what you create stays on this computer.$\r$\n$\r$\nEkfrase Desktop becomes available to everyone who uses this computer. That is why Windows asked for administrator permission. Each person's apps and data stay in their own profile.$\r$\n$\r$\n$_CLICK"
  LangString ekfFimTitulo 1046 "O Ekfrase Desktop está instalado"
  LangString ekfFimTitulo 1033 "Ekfrase Desktop is installed"
  LangString ekfFimTexto 1046 "O castelo vem com o Desktop. Os outros apps você escolhe na tela dos apps, e cada um ganha um atalho próprio no Menu Iniciar e na Área de Trabalho.$\r$\n$\r$\nO Desktop e os apps se atualizam sozinhos. Para mudar isso, abra Atualizações no menu do Desktop."
  LangString ekfFimTexto 1033 "The castle comes with the Desktop. You choose the other apps on the apps screen, and each one gets its own shortcut in the Start menu and on the desktop.$\r$\n$\r$\nThe Desktop and the apps update on their own. To change that, open Updates in the Desktop menu."
  LangString ekfFimAbrir 1046 "Abrir o Ekfrase Desktop"
  LangString ekfFimAbrir 1033 "Open Ekfrase Desktop"

  ; a última página: o "Abrir o Ekfrase Desktop" vem marcado (o MUI marca a caixa quando não há MUI_FINISHPAGE_RUN_NOTCHECKED)
  !define MUI_FINISHPAGE_TITLE "$(ekfFimTitulo)"
  !define MUI_FINISHPAGE_TEXT "$(ekfFimTexto)"
  !define MUI_FINISHPAGE_RUN_TEXT "$(ekfFimAbrir)"
  ; o texto ocupa a página toda e a caixa vai para baixo dele (sem isso, a caixa cobre o segundo parágrafo)
  !define MUI_FINISHPAGE_TEXT_LARGE

  !macro customWelcomePage
    ; na atualização (o --updated), a página não aparece
    !insertmacro skipPageIfUpdated
    !define MUI_WELCOMEPAGE_TITLE "$(ekfBoasVindasTitulo)"
    !define MUI_WELCOMEPAGE_TEXT "$(ekfBoasVindasTexto)"
    !insertmacro MUI_PAGE_WELCOME
  !macroend

!else

  LangString ekfDesBoasVindasTitulo 1046 "Desinstalar o Ekfrase Desktop"
  LangString ekfDesBoasVindasTitulo 1033 "Uninstall Ekfrase Desktop"
  LangString ekfDesBoasVindasTexto 1046 "O Ekfrase Desktop vai sair deste computador, junto com os atalhos dos apps no seu Menu Iniciar e na sua Área de Trabalho.$\r$\n$\r$\nOs apps instalados e os dados que eles guardaram ficam no perfil de cada pessoa, e os textos do Writer ficam na pasta que você escolheu. Se você instalar o Ekfrase Desktop de novo, tudo continua de onde parou.$\r$\n$\r$\n$_CLICK"
  LangString ekfDesBoasVindasTexto 1033 "Ekfrase Desktop will be removed from this computer, along with the app shortcuts in your Start menu and on your desktop.$\r$\n$\r$\nThe installed apps and the data they saved stay in each person's profile, and your Writer texts stay in the folder you chose. If you install Ekfrase Desktop again, everything picks up where it left off.$\r$\n$\r$\n$_CLICK"
  LangString ekfDesFimTitulo 1046 "O Ekfrase Desktop saiu deste computador"
  LangString ekfDesFimTitulo 1033 "Ekfrase Desktop was removed"
  LangString ekfDesFimTexto 1046 "Seus textos e os dados dos apps continuam guardados. Para voltar a usar, baixe o Ekfrase Desktop em ekfrase.com/desktop."
  LangString ekfDesFimTexto 1033 "Your texts and the apps' data are still saved. To use it again, download Ekfrase Desktop at ekfrase.com/desktop."

  !define MUI_FINISHPAGE_TITLE "$(ekfDesFimTitulo)"
  !define MUI_FINISHPAGE_TEXT "$(ekfDesFimTexto)"

  !macro customUnWelcomePage
    !define MUI_WELCOMEPAGE_TITLE "$(ekfDesBoasVindasTitulo)"
    !define MUI_WELCOMEPAGE_TEXT "$(ekfDesBoasVindasTexto)"
    !insertmacro MUI_UNPAGE_WELCOME
  !macroend

  ; Os atalhos "Ekfrase <app>" que o Motor cria (sistema/motor/src/atalhos.ts), pelos nomes fixos, nos dois idiomas. Este
  ; desinstalador roda como administrador: ele não lê nenhuma lista de caminhos (um arquivo do perfil poderia apontar para
  ; qualquer lugar, com curinga ou junção de pasta) e não entra no perfil de outras pessoas. Só apaga estes nomes, no Menu
  ; Iniciar e na Área de Trabalho de quem desinstala. Nos outros perfis, o atalho fica sem o programa (se o Desktop voltar, ele
  ; volta a abrir). App novo com atalho: o nome dele entra aqui (o tests/motor-atalhos.test.ts cobra).
  !macro ekfTirarAtalho NOME
    Delete "$SMPROGRAMS\Ekfrase\${NOME}.lnk"
    Delete "$DESKTOP\${NOME}.lnk"
  !macroend

  !macro customUnInstall
    ; atualizar o Ekfrase Desktop (o instalador novo roda o desinstalador velho com --updated) não tira os atalhos
    ${ifNot} ${isUpdated}
      SetShellVarContext current
      !insertmacro ekfTirarAtalho "Ekfrase Writer"
      !insertmacro ekfTirarAtalho "Ekfrase Notas"
      !insertmacro ekfTirarAtalho "Ekfrase Notes"
      !insertmacro ekfTirarAtalho "Ekfrase Biblioteca"
      !insertmacro ekfTirarAtalho "Ekfrase Library"
      !insertmacro ekfTirarAtalho "Ekfrase Maker"
      RMDir "$SMPROGRAMS\Ekfrase"
      ; instalando de novo, o Motor cria os atalhos dos apps que ficaram (a primeira vez da 0.1.6, outra vez)
      Delete "$APPDATA\Ekfrase\motor\atalhos.json"
      SetShellVarContext all
    ${endIf}
  !macroend

!endif
