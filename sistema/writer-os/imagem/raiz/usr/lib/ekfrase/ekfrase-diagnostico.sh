#!/bin/bash
# SPDX-License-Identifier: MPL-2.0
#
# O DIAGNÓSTICO do Writer OS (15/11/2026: a tela preta no notebook de verdade). Roda como root
# (ekfrase-diagnostico.service), depois da partição de dados, e grava o que aconteceu no boot numa
# pasta que o Windows lê: EKFRASE-DADOS → "Ekfrase Writer/.diagnostico/<data>_<boot>/":
#   resumo.txt   versão, linha do kernel, placas de vídeo (driver, fabricante), módulos de vídeo,
#                firmware que faltou, o que a sessão contou (renderer, quedas do Cage), dados.json
#   journal.txt  journalctl -b (o boot inteiro: o Cage roda com -d, então os erros do EGL estão lá)
#   sessao.txt   só a sessão (Cage + o Writer)
#   dmesg.txt    o kernel
# Quando: aos 20 s, 60 s e 180 s de boot, depois a cada 10 min, e sempre que o Cage sai (uma linha
# nova em /run/ekfrase/sessao/quedas). Ficam só os 5 boots mais novos. Sem a partição de dados,
# não grava nada (nunca escreve em outro disco). Nada sai do pendrive: é para o Alcy plugar no
# Windows e o Claude ler.
# SEM REDES (Bloco F, 25/11/2026): a pasta fica em claro, então tudo passa pelo `ekfrase-sem-redes.pl`
# antes de ir ao disco: os nomes das redes Wi-Fi (as conhecidas e as que estão à vista) viram <rede>, e os
# endereços das placas (MAC, BSSID) viram xx:xx:xx:xx:xx:xx. Sem o filtro, não grava journal nem dmesg.
set -u
PATH=/usr/sbin:/usr/bin:/sbin:/bin
BASE="/dados/Ekfrase Writer/.diagnostico"
GUARDAR=5
SESSAO=/run/ekfrase/sessao
FILTRO=/usr/lib/ekfrase/ekfrase-sem-redes.pl
REDES=/run/ekfrase/diagnostico-redes
export REDES

ID=$(tr -d '-' < /proc/sys/kernel/random/boot_id | cut -c1-8)
PASTA="$BASE/$(date +%Y-%m-%d_%H%M%S)_$ID"
criada=0

preparar() {
  findmnt -n /dados >/dev/null 2>&1 || return 1
  [ "$criada" = 1 ] && [ -d "$PASTA" ] && return 0
  mkdir -p "$PASTA" || return 1
  criada=1
  # só os boots mais novos (o nome começa pela data)
  find "$BASE" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null | sort | head -n "-$GUARDAR" |
    while IFS= read -r velha; do rm -rf "${BASE:?}/$velha"; done
  cat > "$BASE/LEIA-ME.txt" <<'FIM'
Diagnóstico do Ekfrase Writer OS: o que aconteceu em cada boot deste pendrive (o sistema, a placa de
vídeo, a sessão). Uma pasta por boot; ficam as 5 mais novas. Não tem nenhum texto seu: os textos
ficam cifrados em "Ekfrase Writer/dados". Os nomes das redes Wi-Fi e os endereços das placas de rede
saem daqui (aparecem como <rede> e xx:xx:xx:xx:xx:xx). Pode apagar esta pasta quando quiser.
FIM
}

placas() {
  for c in /sys/class/drm/card[0-9]; do
    [ -e "$c/device" ] || continue
    drv=$(basename "$(readlink -f "$c/device/driver" 2>/dev/null)" 2>/dev/null)
    printf '%s driver=%s vendor=%s device=%s\n' "$(basename "$c")" "${drv:-?}" \
      "$(cat "$c/device/vendor" 2>/dev/null)" "$(cat "$c/device/device" 2>/dev/null)"
  done
  for c in /sys/class/drm/card[0-9]-*; do
    [ -e "$c/status" ] && printf '  %s %s %s\n' "$(basename "$c")" "$(cat "$c/status")" "$(cat "$c/enabled" 2>/dev/null)"
  done
  ls -l /dev/dri 2>&1
}

# os nomes de rede que o NetworkManager conhece agora (perfis e as redes à vista), um por linha, só para o filtro
nomes_de_rede() {
  ( umask 077
    { nmcli -g NAME connection show 2>/dev/null   # a casca dá à conexão o nome da rede (sistema.ts)
      nmcli -g SSID device wifi list --rescan no 2>/dev/null
      cat /run/ekfrase/vpn-servidores 2>/dev/null   # os servidores das VPNs (o ekfrase-vpn.sh anota; W4)
    } | grep -v '^$' | sort -u > "$REDES.tmp" && mv -f "$REDES.tmp" "$REDES" )
}

# O QUE A SESSÃO (O WRITER) ESCREVEU (achado 2 da revisão de segurança, 25/11): a pasta é do writer, então o root
# nunca segue um link dela (O_NOFOLLOW), não espera num FIFO (O_NONBLOCK + timeout), só lê arquivo comum e no máximo
# 64 KB. Sem isso, um link para /dev/nvme0n1p3 copiava o disco interno para o pendrive, em claro.
da_sessao() {
  timeout 5 perl -e 'use Fcntl; sysopen(my $f, $ARGV[0], O_RDONLY | O_NOFOLLOW | O_NONBLOCK) or exit 1;
    -f $f or exit 1; my $b = ""; sysread($f, $b, 65536); print $b;' -- "$SESSAO/$1" 2>/dev/null
}

# o filtro; sem perl ou sem o filtro, nada passa
limpar() {
  if [ -r "$FILTRO" ] && command -v perl >/dev/null 2>&1; then perl "$FILTRO"; else cat >/dev/null; echo "(sem o filtro de redes: não gravado)"; fi
}

# segundos a partir de date +%z (+0200 ou -0300)
segundos() { local z=$1 s=1; [ "${z:0:1}" = - ] && s=-1; echo $((s * (10#${z:1:2} * 3600 + 10#${z:3:2} * 60))); }

# assinatura estável desta máquina (não identifica o usuário, só diferencia PCs ao usar o mesmo pendrive)
id_maquina() {
  cat /sys/class/dmi/id/sys_vendor /sys/class/dmi/id/product_name /sys/class/dmi/id/board_name /sys/class/dmi/id/bios_version /sys/class/dmi/id/product_uuid 2>/dev/null | sha256sum | cut -c1-16
}

# FB-0055: quando o NTP sincroniza (e o fuso não é UTC), descobre se o relógio da placa está em UTC ou LOCAL e grava
# só em "/dados/Ekfrase Writer/.rtc-modo" (sem tocar no relógio da placa nem no Windows). Devolve 0 ao gravar.
detectar_rtc() {
  findmnt -n /dados >/dev/null 2>&1 || return 1
  local PASTA_APP="/dados/Ekfrase Writer"
  local RTC_ARQ="$PASTA_APP/.rtc-modo"
  [ -d "$PASTA_APP" ] && [ ! -L "$PASTA_APP" ] || return 1
  [ -L "$RTC_ARQ" ] && return 1

  local NTP=0
  if [ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" = "yes" ]; then
    NTP=1
  elif command -v chronyc >/dev/null 2>&1 && chronyc tracking 2>/dev/null | grep -qE '^Stratum[[:space:]]*:[[:space:]]*([1-9]|1[0-4])([[:space:]]|$)'; then
    NTP=1
  fi
  [ "$NTP" = 1 ] || return 1

  local RTC SYS TZ_S ABS_TZ DIFF_UTC DIFF_LOCAL MODO ID_M TMP RESTANTES
  RTC=$(cat /sys/class/rtc/rtc0/since_epoch 2>/dev/null || true)
  case "$RTC" in
    '' | *[!0-9]*) return 1 ;;
  esac
  SYS=$(date +%s)
  TZ_S=$(segundos "$(date +%z)")
  ABS_TZ=${TZ_S#-}
  [ "$ABS_TZ" -ge 1800 ] || return 1

  DIFF_UTC=$((RTC - SYS)); DIFF_UTC=${DIFF_UTC#-}
  DIFF_LOCAL=$((RTC - (SYS + TZ_S))); DIFF_LOCAL=${DIFF_LOCAL#-}
  if [ "$DIFF_UTC" -lt 300 ] && [ "$DIFF_LOCAL" -gt 900 ]; then
    MODO=UTC
  elif [ "$DIFF_LOCAL" -lt 300 ] && [ "$DIFF_UTC" -gt 900 ]; then
    MODO=LOCAL
  else
    return 1
  fi

  ID_M=$(id_maquina)
  [ -n "$ID_M" ] || return 1
  RESTANTES=""
  if [ -f "$RTC_ARQ" ] && [ ! -L "$RTC_ARQ" ]; then
    RESTANTES=$(grep -v "^$ID_M " "$RTC_ARQ" 2>/dev/null | head -n 19 || true)
  fi
  TMP=$(mktemp -p "$PASTA_APP" .rtc-modo.tmp.XXXXXX 2>/dev/null) || return 1
  {
    printf '%s %s\n' "$ID_M" "$MODO"
    [ -n "$RESTANTES" ] && printf '%s\n' "$RESTANTES"
  } > "$TMP" && mv -f "$TMP" "$RTC_ARQ" || { rm -f "$TMP"; return 1; }
  return 0
}

# os teclados, para o defeito "as letras saem como números" (o Num Lock e o teclado numérico embutido). Nenhuma tecla
# apertada entra aqui: só os aparelhos, as luzes, o layout e o que o ekfrase-numlock decidiu.
teclados() {
  echo "aparelhos (kbd):"
  awk 'BEGIN { RS = "" } /Handlers=.*kbd/' /proc/bus/input/devices 2>/dev/null | grep -E '^(I|N|P|H|B: (EV|LED))' | sed 's/^/  /'
  echo "luzes:"
  for l in /sys/class/leds/*numlock /sys/class/leds/*capslock; do
    [ -e "$l/brightness" ] && printf '  %s %s\n' "$(basename "$l")" "$(cat "$l/brightness")"
  done
  for c in /sys/class/drm/card[0-9]-eDP-* /sys/class/drm/card[0-9]-LVDS-* /sys/class/drm/card[0-9]-DSI-*; do
    [ -e "$c/edid" ] && printf 'tela embutida: %s %s cm de largura\n' "$(basename "$c")" "$(od -An -t u1 -j21 -N1 "$c/edid" 2>/dev/null | tr -d ' ')"
  done
  echo "gabinete: $(cat /sys/class/dmi/id/chassis_type 2>/dev/null)"
  echo "num lock: $(da_sessao numlock || echo '?')"
  journalctl -b --no-pager -o cat -u ekfrase-numlock.service 2>/dev/null | grep '^ekfrase-numlock:' | tail -n 6 | sed 's/^/  /'
  echo "layout do Cage: $(tr '\0' '\n' <"/proc/$(pgrep -o -x cage)/environ" 2>/dev/null | grep -E '^XKB_DEFAULT_(LAYOUT|VARIANT)=' | tr '\n' ' ')"
}

fotografar() {
  detectar_rtc || true
  preparar || return 0
  nomes_de_rede
  {
    echo "motivo: $1"
    echo "agora: $(date -Is)  ligado há: $(cut -d' ' -f1 /proc/uptime) s"
    echo "versao: $(cat /etc/ekfrase/versao 2>/dev/null)"
    echo "kernel: $(uname -r)"
    echo "cmdline: $(cat /proc/cmdline)"
    echo "maquina: $(cat /sys/class/dmi/id/sys_vendor /sys/class/dmi/id/product_name /sys/class/dmi/id/product_version 2>/dev/null | tr '\n' ' ')"
    echo "bios: $(cat /sys/class/dmi/id/bios_version /sys/class/dmi/id/bios_date 2>/dev/null | tr '\n' ' ')"
    echo "secureboot: $(od -An -t u1 -j4 -N1 /sys/firmware/efi/efivars/SecureBoot-8be4df61-93ca-11d2-aa0d-00e098032b8c 2>/dev/null | tr -d ' ')"
    # o relógio da placa: LOCAL (como o Windows) ou UTC (gravado por máquina em .rtc-modo quando há rede); nunca escreve no hardware
    echo "relogio: placa=$(sed -n 3p /etc/adjtime 2>/dev/null) fuso=$(readlink /etc/localtime | sed 's|.*/zoneinfo/||') agora=$(date '+%F %T %z') rtc=$(cat /sys/class/rtc/rtc0/since_epoch 2>/dev/null || echo '?') sys=$(date +%s)"
    echo "memoria:$(grep -E '^(MemTotal|MemAvailable)' /proc/meminfo | tr -s ' ' | tr '\n' ' ')"
    echo
    echo "== placas de vídeo"
    placas
    echo
    echo "== módulos de vídeo"
    lsmod 2>/dev/null | grep -E '^(i915|xe|amdgpu|radeon|nouveau|simpledrm|virtio_gpu|efifb|drm) ' || echo "(nenhum)"
    echo
    echo "== teclados"
    teclados
    echo
    echo "== firmware que faltou ou falhou (dmesg)"
    dmesg 2>/dev/null | grep -iE 'firmware|fw:|guc|huc|dmc' | grep -iE 'fail|error|missing|not found|-2' | tail -n 40 || true
    echo
    echo "== a sessão"
    echo "renderer: $(da_sessao renderer || echo '?')"
    echo "quedas do Cage (hora código segundos renderer):"
    da_sessao quedas || echo "(nenhuma)"
    echo "dados.json: $(cat /run/ekfrase/dados.json 2>/dev/null)"
    echo
    echo "== serviços que falharam"
    systemctl --failed --no-pager --no-legend 2>&1
  } 2>&1 | limpar > "$PASTA/resumo.txt.tmp"
  journalctl -b --no-pager -o short-monotonic 2>&1 | tail -n 40000 | limpar > "$PASTA/journal.txt.tmp"
  journalctl -b --no-pager -o short-monotonic -u ekfrase-sessao.service 2>&1 | tail -n 8000 | limpar > "$PASTA/sessao.txt.tmp"
  dmesg 2>&1 | limpar > "$PASTA/dmesg.txt.tmp"
  for f in resumo journal sessao dmesg; do mv -f "$PASTA/$f.txt.tmp" "$PASTA/$f.txt"; done
  sync -f "$PASTA/resumo.txt" 2>/dev/null || sync
  echo "ekfrase-diagnostico: gravado ($1) em $PASTA"
}

PROXIMOS=(20 60 180)
quedas_vistas=0
rtc_salvo=0
proximo=${PROXIMOS[0]}
i=0
while true; do
  if [ "$rtc_salvo" = 0 ] && detectar_rtc; then rtc_salvo=1; fi
  agora=$(cut -d. -f1 /proc/uptime)
  n=$(da_sessao quedas | wc -l)
  if [ "$n" -gt "$quedas_vistas" ]; then
    quedas_vistas=$n
    fotografar "o Cage saiu ($n)"
  elif [ "$agora" -ge "$proximo" ]; then
    fotografar "${agora} s de boot"
    i=$((i + 1))
    if [ "$i" -lt "${#PROXIMOS[@]}" ]; then proximo=${PROXIMOS[$i]}; else proximo=$((agora + 600)); fi
  fi
  sleep 5
done
