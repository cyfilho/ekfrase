#!/bin/bash
# SPDX-License-Identifier: MPL-2.0
#
# A BASE do Writer OS (docs/ATUALIZACOES.md §8, U3): o que o pacote do app (o app.asar) exige do sistema por baixo.
# É o SHA-256 (hex) do texto
#   contrato=<o número de raiz/etc/ekfrase/contrato>
#   electron=<SHA-256 do executável da casca: o Electron>
#   nativo=<SHA-256 de resources/nativo/better_sqlite3.node>
# Usado em dois lugares, que têm de dar o MESMO número: o ganchos/rodar.sh grava em /etc/ekfrase/base da imagem, e o
# CI (writer-os.yml) põe no manifesto do pacote do app. O contrato sobe À MÃO quando muda a conversa entre a casca e
# os serviços do sistema (os sockets ekfrase-atualizar, -instalar e -vpn, o sistema.json, o ekfrase-app): um app novo
# que fala diferente não pode cair num sistema velho.
#
#   bash base.sh <pasta da casca: linux-unpacked ou /opt/ekfrase-writer> <arquivo do contrato>
set -euo pipefail
CASCA=$1
CONTRATO=$(tr -cd '0-9' <"$2")
[ -n "$CONTRATO" ] || { echo "base.sh: contrato vazio" >&2; exit 1; }
soma() { sha256sum "$1" | cut -d' ' -f1; }
printf 'contrato=%s\nelectron=%s\nnativo=%s\n' "$CONTRATO" "$(soma "$CASCA/ekfrase-writer")" "$(soma "$CASCA/resources/nativo/better_sqlite3.node")" | sha256sum | cut -d' ' -f1
