#!/bin/bash
# SPDX-License-Identifier: MPL-2.0
#
# A SESSÃO do Writer OS (PLANO §6.3), como o usuário writer (ekfrase-sessao.service): o Cage (um
# compositor Wayland de quiosque: uma janela só, sem trocar de terminal) com a casca do Writer em
# modo OS. É um laço: trocar o teclado é a casca gravar o sistema.json e sair; o Cage abre de novo,
# com o teclado novo (ele só lê o teclado ao abrir).
#
# Em /run/ekfrase/sessao/ (do writer; o ekfrase-diagnostico.service cria): `renderer` (auto | pixman,
# o jeito de desenhar da vez) e `quedas` (uma linha por saída do Cage: hora, código, segundos,
# renderer). O diagnóstico grava o journal no pendrive a cada linha nova.
set -u
export LANG=C.UTF-8 XDG_SESSION_TYPE=wayland
SESSAO=/run/ekfrase/sessao
# a máquina virtual do teste não tem GPU; o teste da placa de vídeo (qemu.py --gpu) tem
if [ -e /etc/ekfrase/teste ] && [ ! -e /run/ekfrase/teste/gpu ]; then export WLR_RENDERER=pixman WLR_NO_HARDWARE_CURSORS=1; fi

# Só o app, sem reiniciar (docs/ATUALIZACOES.md §8, U3): a casca grava $SESSAO/reabrir e sai (com o código 75, que o Cage
# pode não repassar: o arquivo é o que vale) para reabrir com o app novo; o laço
# pede ao root (ekfrase-app.path: um arquivo em $SESSAO) que o ponha no lugar e espera o pedido sumir (o app já está lá).
# O app novo em teste (/run/ekfrase/app diz "tentando") que cai em menos de 15 s volta para o de antes do mesmo jeito.
REABRIR=75
pedir_app() {
  [ -d "$SESSAO" ] && [ -w "$SESSAO" ] || return 0
  : >"$SESSAO/app-$1"
  local i
  for i in $(seq 1 60); do
    [ -e "$SESSAO/app-$1" ] || return 0
    sleep 0.5
  done
  echo "ekfrase-sessao: o pedido app-$1 não foi atendido em 30 s" >&2
  rm -f "$SESSAO/app-$1"
}

registrar() { [ -d "$SESSAO" ] && [ -w "$SESSAO" ] && printf '%s\n' "$2" > "$SESSAO/$1.tmp" && mv -f "$SESSAO/$1.tmp" "$SESSAO/$1"; }

# Rede de segurança: se o Cage cai em menos de 15 s duas vezes seguidas (a placa de vídeo não
# abriu: driver, EGL, firmware), passa a desenhar sem a placa (pixman). Antes disso a tela ficava
# preta para sempre, com o Cage abrindo e caindo em laço (15/11/2026).
QUEDAS=0
while true; do
  if [ "$QUEDAS" -ge 2 ] && [ "${WLR_RENDERER:-}" != pixman ]; then
    echo "ekfrase-sessao: o Cage caiu $QUEDAS vezes; sigo sem a placa de vídeo (pixman)" >&2
    export WLR_RENDERER=pixman WLR_NO_HARDWARE_CURSORS=1
  fi
  registrar renderer "${WLR_RENDERER:-auto}"
  INICIO=$(date +%s)
  ARQ="/dados/Ekfrase Writer/sistema.json"
  [ -f "$ARQ" ] || ARQ=/run/ekfrase/sistema.json
  TECLADO=$(grep -o '"teclado"[[:space:]]*:[[:space:]]*"[a-z-]*"' "$ARQ" 2>/dev/null | head -1 | sed 's/.*"\([^"]*\)"$/\1/')
  VARIANTE=
  case "$TECLADO" in
    us | gb | pt | es | latam | fr | ca | be | ch | de | it | se | no | dk | fi | pl | tr) LAYOUT=$TECLADO ;;
    us-intl) LAYOUT=us VARIANTE=intl ;;
    us-dvorak) LAYOUT=us VARIANTE=dvorak ;;
    us-colemak) LAYOUT=us VARIANTE=colemak ;;
    ch-fr) LAYOUT=ch VARIANTE=fr ;;
    *) LAYOUT=br ;;
  esac
  XKB_DEFAULT_LAYOUT=$LAYOUT XKB_DEFAULT_VARIANT=$VARIANTE cage -d -- /opt/ekfrase-writer/ekfrase-writer --modo-os --ozone-platform=wayland
  CODIGO=$?
  DURACAO=$(($(date +%s) - INICIO))
  echo "ekfrase-sessao: o Cage saiu (código $CODIGO, depois de ${DURACAO} s, renderer ${WLR_RENDERER:-auto})" >&2
  [ -d "$SESSAO" ] && [ -w "$SESSAO" ] && echo "$(date +%s) $CODIGO $DURACAO ${WLR_RENDERER:-auto}" >> "$SESSAO/quedas"
  if [ "$CODIGO" = "$REABRIR" ] || [ -e "$SESSAO/reabrir" ]; then
    rm -f "$SESSAO/reabrir"
    echo "ekfrase-sessao: a casca pediu para reabrir com o app novo" >&2
    pedir_app trocar
    QUEDAS=0
    continue
  fi
  if [ "$DURACAO" -lt 15 ] && grep -q ' tentando$' /run/ekfrase/app 2>/dev/null; then
    echo "ekfrase-sessao: o app novo caiu logo ao abrir; volto para o de antes" >&2
    pedir_app caiu
  fi
  if [ "$DURACAO" -lt 15 ]; then QUEDAS=$((QUEDAS + 1)); else QUEDAS=0; fi
  sleep 1
done
