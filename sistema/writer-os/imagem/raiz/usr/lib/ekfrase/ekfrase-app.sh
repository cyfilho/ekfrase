#!/bin/bash
# SPDX-License-Identifier: MPL-2.0
#
# O APP NO LUGAR (docs/ATUALIZACOES.md §8, U3), como root. Escolhe qual app.asar a casca abre e o põe por cima do da
# imagem (mount --bind, só leitura, em /opt/ekfrase-writer/resources/app.asar). Roda:
#   boot     antes da sessão (ekfrase-app.service): o novo que nunca abriu ganha a vez; o que já tentou e não
#            confirmou (desligaram no meio, ou não abriu) volta para o de antes
#   pedido   quando a sessão pede (ekfrase-app.path, um arquivo em /run/ekfrase/sessao/): app-trocar (a casca saiu
#            para reabrir com o app novo) ou app-caiu (o app novo caiu logo ao abrir: volta para o de antes)
# A sessão espera o arquivo do pedido sumir antes de abrir o Cage de novo: ele só some depois do app no lugar.
# Nada do que o writer escreve é lido além do NOME do arquivo do pedido; a escolha vem do estado da partição de boot.
set -u
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export LC_ALL=C
umask 022
shopt -s nullglob
# shellcheck source=ekfrase-app-comum.sh
. /usr/lib/ekfrase/ekfrase-app-comum.sh

MOTIVO=${1:-boot}
PEDIDOS=/run/ekfrase/sessao
diario() { echo "ekfrase-app: $*" >&2; }

CAIU=0
[ "$MOTIVO" = pedido ] && [ -e "$PEDIDOS/app-caiu" ] && CAIU=1
REMONTOU=0
fim() {
  if [ "$REMONTOU" = 1 ]; then
    sync
    mount -o remount,ro "$APP_MEDIO" 2>/dev/null
  fi
  # por último: a sessão espera isto sumir para abrir o Cage
  rm -f "$PEDIDOS/app-trocar" "$PEDIDOS/app-caiu"
}
trap fim EXIT

# o mesmo cadeado do ekfrase-atualizar (os dois gravam na partição de boot)
mkdir -p /run/ekfrase
exec 9>/run/ekfrase/atualizar.trava
flock -w 60 9 || diario "o cadeado demorou; sigo assim mesmo"

ATUAL=$(app_ler atual)
NOVO=$(app_ler novo)
TENTOU=$(app_ler tentou)
FALHOU=$(app_ler falhou)
ANTES="$ATUAL/$NOVO/$TENTOU/$FALHOU"

ESCOLHIDO=
TENTANDO=0
if [ -n "$NOVO" ]; then
  if [ "$TENTOU" = 1 ] && { [ "$CAIU" = 1 ] || [ "$MOTIVO" = boot ]; }; then
    diario "o app $NOVO não abriu (ou não confirmou): volto para ${ATUAL:-o da imagem}"
    FALHOU=$NOVO
    NOVO=
    TENTOU=
  else
    TENTOU=1
    ESCOLHIDO=$NOVO
    TENTANDO=1
  fi
fi
[ -n "$ESCOLHIDO" ] || ESCOLHIDO=$ATUAL
if [ -n "$ESCOLHIDO" ] && ! app_valido "$ESCOLHIDO"; then
  diario "o app $ESCOLHIDO não serve neste sistema (outra base, mais velho que a imagem ou mexido)"
  if [ "$TENTANDO" = 1 ]; then
    FALHOU=$NOVO
    NOVO=
    TENTOU=
    TENTANDO=0
  else
    # a imagem nova (§4) já traz um app igual ou maior, ou mudou a base: o atual deixa de valer
    ATUAL=
  fi
  ESCOLHIDO=$ATUAL
  [ -z "$ESCOLHIDO" ] || app_valido "$ESCOLHIDO" || ESCOLHIDO=
fi

# o estado só é regravado quando mudou (a partição de boot fica só leitura no resto do tempo)
if [ "$ANTES" != "$ATUAL/$NOVO/$TENTOU/$FALHOU" ] && [ -d "$APP_DIR" ]; then
  if mount -o remount,rw "$APP_MEDIO" 2>/dev/null; then
    REMONTOU=1
    app_escrever "$ATUAL" "$NOVO" "$TENTOU" "$FALHOU" || diario "não consegui gravar o estado"
    # o que não vale mais (outra base, mais velho que a imagem) sai; ficam o atual, o novo e o de antes
    for d in "$APP_DIR"/*/; do
      d=${d%/}
      v=${d##*/}
      [ "$v" = "$ATUAL" ] || [ "$v" = "$NOVO" ] || app_valido "$v" || rm -rf "${APP_DIR:?}/$v"
    done
  else
    diario "a partição de boot não ficou gravável"
  fi
fi

# tira o que estava por cima (pode haver mais de um, de trocas anteriores) e põe o escolhido
while findmnt -rno TARGET | grep -qxF "$APP_ALVO"; do umount "$APP_ALVO" || break; done
if [ -n "$ESCOLHIDO" ] && mount --bind "$APP_DIR/$ESCOLHIDO/app.asar" "$APP_ALVO" && mount -o remount,bind,ro "$APP_ALVO"; then
  if [ "$TENTANDO" = 1 ]; then AGORA="$ESCOLHIDO tentando"; else AGORA="$ESCOLHIDO confirmado"; fi
else
  [ -z "$ESCOLHIDO" ] || diario "não consegui pôr o app $ESCOLHIDO no lugar: fica o da imagem"
  AGORA=imagem
fi
printf '%s\n' "$AGORA" >"$APP_RUN.novo" && chmod 0644 "$APP_RUN.novo" && mv -f "$APP_RUN.novo" "$APP_RUN"
diario "$MOTIVO: $AGORA (atual=${ATUAL:--} novo=${NOVO:--} falhou=${FALHOU:--})"
