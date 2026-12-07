#!/bin/sh
# SPDX-License-Identifier: MPL-2.0
#
# O Reiniciar volta ao Writer OS (FB-0051 b, 04/12/2026). Sem isto, o firmware segue o BootOrder e o computador
# reinicia no Windows. Roda como root SÓ no reinício (ekfrase-voltar.service, WantedBy=reboot.target): põe o BootNext
# (vale uma vez) na entrada de onde o computador ligou agora (BootCurrent), no pendrive e no disco. Desligar não passa
# por aqui: o próximo ligar segue a ordem do firmware. Sem EFI, sem BootCurrent ou com o firmware recusando, sai
# quieto e o reinício segue como antes. O usuário writer não ganha permissão nenhuma.
set -u
PATH=/usr/sbin:/usr/bin:/sbin:/bin
V=/sys/firmware/efi/efivars
[ -d "$V" ] || exit 0
# no fim do desligamento o efivarfs pode já ter saído: monta de novo
mountpoint -q "$V" || mount -t efivarfs efivarfs "$V" 2>/dev/null || exit 0
atual=$(efibootmgr 2>/dev/null | sed -n 's/^BootCurrent: *\([0-9A-Fa-f]\{4\}\).*/\1/p')
[ -n "$atual" ] || exit 0
efibootmgr -q -n "$atual" >/dev/null 2>&1 || true
exit 0
