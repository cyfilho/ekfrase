#!/bin/bash
# SPDX-License-Identifier: MPL-2.0
#
# O QUE O ekfrase-app.sh E O ekfrase-atualizar.sh DIVIDEM sobre o pacote só do app (docs/ATUALIZACOES.md §8, U3).
# Só funções e nomes; quem inclui (`.`) é root.
#
# Na partição de boot (EKFR-BOOT, onde o writer não grava): /app/<versão>/app.asar e /app/<versão>/app.json (o
# manifesto, já conferido pelo aplicar-app) e /app/estado, com uma linha por nome:
#   atual=<versão>    o app que já abriu e foi confirmado (vazio: o da imagem)
#   novo=<versão>     o que espera a vez de abrir
#   tentou=1          o novo já foi posto no lugar uma vez e ainda não confirmou
#   falhou=<versão>   o último que não abriu (a casca avisa e não instala de novo)
# Em /run/ekfrase/app (lido pela casca e pela sessão): "<versão> tentando", "<versão> confirmado" ou "imagem".

APP_MEDIO=/run/live/medium
APP_DIR=$APP_MEDIO/app
APP_ESTADO=$APP_DIR/estado
APP_ALVO=/opt/ekfrase-writer/resources/app.asar
APP_RUN=/run/ekfrase/app
APP_MAX=$((256 * 1024 * 1024))

# um campo do estado (só letras minúsculas, números, ponto e traço)
app_ler() {
  [ -f "$APP_ESTADO" ] || return 0
  sed -n "s/^$1=//p" "$APP_ESTADO" | head -1 | tr -cd 'a-z0-9.-'
}

# o estado inteiro de novo, pelo .novo + troca de nome (a partição de boot já está gravável)
app_escrever() {
  mkdir -p "$APP_DIR" || return 1
  printf 'atual=%s\nnovo=%s\ntentou=%s\nfalhou=%s\n' "$1" "$2" "$3" "$4" >"$APP_ESTADO.novo" || return 1
  sync
  mv -f "$APP_ESTADO.novo" "$APP_ESTADO" || return 1
  sync
}

# [maior menor correção teste] de uma versão (a estável vale mais que as de teste dela)
app_partes() {
  [[ $1 =~ ^([0-9]{1,6})\.([0-9]{1,6})\.([0-9]{1,6})(-teste\.([0-9]{1,6}))?$ ]] || return 1
  echo "$((10#${BASH_REMATCH[1]})) $((10#${BASH_REMATCH[2]})) $((10#${BASH_REMATCH[3]})) $((10#${BASH_REMATCH[5]:-9999999}))"
}
# $1 é mais nova que $2?
app_maior() {
  local a b i
  read -ra a <<<"$(app_partes "$1")"
  read -ra b <<<"$(app_partes "$2")"
  [ "${#a[@]}" = 4 ] || return 1
  [ "${#b[@]}" = 4 ] || return 0
  for i in 0 1 2 3; do
    [ "${a[i]}" -gt "${b[i]}" ] && return 0
    [ "${a[i]}" -lt "${b[i]}" ] && return 1
  done
  return 1
}

app_imagem() { head -c 40 /etc/ekfrase/versao 2>/dev/null | tr -cd '0-9a-z.-'; }
app_base() { head -c 64 /etc/ekfrase/base 2>/dev/null | tr -cd '0-9a-f'; }

# o app <versão> da partição de boot pode ir para o lugar? (a base é a deste sistema, é mais novo que o da imagem, e o
# app.asar confere com o manifesto, lido de novo do disco)
app_valido() {
  local v=$1 d linha nome tam sha
  [ -n "$v" ] || return 1
  d=$APP_DIR/$v
  [ -d "$d" ] && [ ! -L "$d" ] && [ -f "$d/app.asar" ] && [ ! -L "$d/app.asar" ] && [ -f "$d/app.json" ] && [ ! -L "$d/app.json" ] || return 1
  app_maior "$v" "$(app_imagem)" || return 1
  jq -e --arg v "$v" --arg b "$(app_base)" '.versao == $v and .base == $b' "$d/app.json" >/dev/null 2>&1 || return 1
  linha=$(jq -r '[.arquivos[] | select(.papel == "app.asar")] | if length == 1 then (.[0] | "\(.nome)\t\(.tamanho)\t\(.sha256)") else "" end' "$d/app.json" 2>/dev/null)
  IFS=$'\t' read -r nome tam sha <<<"$linha"
  [[ ${tam:-} =~ ^[1-9][0-9]{0,9}$ && ${sha:-} =~ ^[0-9a-f]{64}$ ]] || return 1
  [ "$(stat -c %s "$d/app.asar")" = "$tam" ] || return 1
  [ "$(sha256sum "$d/app.asar" | cut -d' ' -f1)" = "$sha" ]
}

# o que está no lugar agora (o que a casca e a sessão leem)
app_agora() { head -c 80 "$APP_RUN" 2>/dev/null | tr -cd 'a-z0-9. -'; }
