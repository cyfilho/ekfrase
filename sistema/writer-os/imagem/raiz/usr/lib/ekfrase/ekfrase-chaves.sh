#!/bin/bash
# SPDX-License-Identifier: MPL-2.0
#
# AS CHAVES DO LACRE NO WRITER OS (docs/protocolo/chaves/README.md; docs/ATUALIZACOES.md §7): o aviso de chave nova e a
# cadeia, para o ekfrase-atualizar.sh (root) conferir tudo de novo, a partir da gênese que vem no sistema, antes de
# gravar uma atualização. Uma biblioteca (`source`), sem estado próprio: só jq, minisign, sha256sum, base64 e od.
#
# A MESMA regra, na mesma ordem e com os mesmos erros, de packages/atualizacoes/src/aviso.ts: mudou lá, mude aqui. Os
# casos de docs/protocolo/chaves/casos.json conferem as duas (tests/chaves.test.ts, onde houver bash, jq e minisign).
#
#   cadeia_de_chaves <genese.json> <saida.json> <trabalho> <pasta>...
#       junta a cadeia (§5) a partir da gênese com os avisos das pastas, em ordem de preferência, e grava a confiança
#       final em <saida.json>. 0 = ok. Senão: CADEIA_ERRO (tamanho, lacre, formato, fora-de-ordem, conflito, regra,
#       sem-chave) e CADEIA_N (o número do aviso). CADEIA_USADOS: um "<pasta><TAB><nome>" por aviso aplicado, em ordem.
#   chaves_com <confianca.json> <papel>
#       uma chave (a linha base64 do .pub) por linha, das que têm o papel (lancamentos | avisos).

AVISO_MAX=4096

# as expressões são as do TypeScript; \A e \z (o $ do jq também casa antes de uma quebra de linha no fim)
JQ_ID='def id: type == "string" and test("\\A[0-9A-F]{16}\\z");'
JQ_PAPEIS='def papeis: type == "array" and length >= 1 and length <= 2 and (unique | length) == length and all(.[]; . == "lancamentos" or . == "avisos");'
JQ_ORDEM='def ordem: . as $ps | ["lancamentos", "avisos"] | map(select(. as $p | $ps | any(. == $p)));'
JQ_CONFIANCA="$JQ_ID $JQ_PAPEIS"'
length == 1 and (.[0] |
  type == "object" and keys == ["chaves", "n", "ultimo"]
  and (.n | type == "number" and . == floor and . >= 0 and . <= 9999)
  and (if .n == 0 then .ultimo == null else (.ultimo | type == "string" and test("\\A[0-9a-f]{64}\\z")) end)
  and (.chaves | type == "array" and length >= 1 and length <= 16
    and all(.[]; type == "object" and keys == ["chave", "id", "papeis"] and (.id | id) and (.chave | type == "string") and (.papeis | papeis))
    and ([.[].id] | unique | length) == length))'
JQ_AVISO="$JQ_ID $JQ_PAPEIS"'
length == 1 and (.[0] |
  type == "object" and keys == ["anterior", "aposentar", "data", "ekfrase", "motivo", "n", "nova", "texto", "v"]
  and .ekfrase == "aviso-de-chave" and .v == 1
  and (.n | type == "number" and . == floor and . >= 1 and . <= 9999)
  and (.anterior == null or (.anterior | type == "string" and test("\\A[0-9a-f]{64}\\z")))
  and (.data | type == "string" and test("\\A[0-9]{4}-[0-9]{2}-[0-9]{2}\\z"))
  and (.motivo == "rotina" or .motivo == "vazou")
  and (.texto | type == "string")
  and (.nova | type == "object" and keys == ["chave", "id", "papeis"])
  and (.nova.id | id)
  and (.nova.chave | type == "string" and test("\\A[A-Za-z0-9+/]{56}\\z"))
  and (.nova.papeis | papeis)
  and (.aposentar | type == "array" and length <= 8 and all(.[]; id) and (unique | length) == length))'

# o texto que o jq devolve, sem o \r (o jq do Windows termina as linhas assim; os testes rodam lá também)
jqr() { jq -r "$@" | tr -d '\r'; }

chaves_com() { jqr --arg p "$2" '.chaves[] | select(.papeis | any(. == $p)) | .chave' "$1"; }

# a linha base64 da chave decodifica em 42 bytes: "Ed", o id (do byte mais baixo ao mais alto) e os 32 da chave?
chave_confere() {
  local hex i inv=
  [[ $1 =~ ^[A-Za-z0-9+/]{56}$ && $2 =~ ^[0-9A-F]{16}$ ]] || return 1
  hex=$(printf '%s' "$1" | base64 -d 2>/dev/null | od -An -v -tx1 | tr -d ' \n')
  [ "${#hex}" = 84 ] && [ "${hex:0:4}" = 4564 ] || return 1
  for i in 18 16 14 12 10 8 6 4; do inv+=${hex:i:2}; done
  [ "${inv^^}" = "$2" ]
}

# só o formato com pré-hash (ED), como o packages/atualizacoes (o "Ed" antigo é recusado lá)
assinatura_ed() {
  local b
  b=$(grep -v '^[[:space:]]*$' "$1" | sed -n 2p | tr -d '\r[:space:]' | base64 -d 2>/dev/null | head -c 2)
  [ "$b" = ED ]
}

falha_aviso() {
  CADEIA_ERRO=$1
  return 1
}

# aplicar_aviso <confianca.json> <aviso> <aviso.minisig> <saida.json>: §4, na ordem
aplicar_aviso() {
  local c=$1 a=$2 s=$3 saida=$4 ch comentario= assinou=0 n esperado
  [ "$(stat -c %s "$a")" -le "$AVISO_MAX" ] && [ "$(stat -c %s "$s")" -le "$AVISO_MAX" ] || falha_aviso tamanho || return 1
  if assinatura_ed "$s"; then
    while IFS= read -r ch; do
      if comentario=$(minisign -V -Q -P "$ch" -m "$a" -x "$s" 2>/dev/null); then
        assinou=1
        break
      fi
    done < <(chaves_com "$c" avisos)
  fi
  [ "$assinou" = 1 ] || falha_aviso lacre || return 1
  comentario=${comentario%$'\r'}
  jq -e -s "$JQ_AVISO" "$a" >/dev/null 2>&1 || falha_aviso formato || return 1
  n=$(jqr .n "$a")
  [ "$comentario" = "Ekfrase aviso de chave $n" ] || falha_aviso formato || return 1
  chave_confere "$(jqr .nova.chave "$a")" "$(jqr .nova.id "$a")" || falha_aviso formato || return 1
  esperado=$(($(jqr .n "$c") + 1))
  [ "$n" = "$esperado" ] || falha_aviso fora-de-ordem || return 1
  jq -e --slurpfile c "$c" '.anterior == $c[0].ultimo' "$a" >/dev/null || falha_aviso conflito || return 1
  jq -e --slurpfile c "$c" '[$c[0].chaves[].id] as $ids | (.nova.id as $x | $ids | any(. == $x) | not) and all(.aposentar[]; . as $x | $ids | any(. == $x))' "$a" >/dev/null ||
    falha_aviso regra || return 1
  jq --slurpfile c "$c" --arg h "$(sha256sum "$a" | cut -d' ' -f1)" "$JQ_ORDEM"'
    . as $a | {n: $a.n, ultimo: $h,
      chaves: ([$c[0].chaves[] | select(.id as $i | $a.aposentar | any(. == $i) | not)] + [{id: $a.nova.id, chave: $a.nova.chave, papeis: ($a.nova.papeis | ordem)}])}' \
    "$a" >"$saida" || falha_aviso formato || return 1
  jq -e '(.chaves | any(.papeis | any(. == "avisos"))) and (.chaves | any(.papeis | any(. == "lancamentos")))' "$saida" >/dev/null ||
    falha_aviso sem-chave || return 1
}

cadeia_de_chaves() {
  local genese=$1 saida=$2 trab=$3 n prox nome p primeiro ch id
  shift 3
  CADEIA_ERRO=
  CADEIA_N=0
  CADEIA_USADOS=()
  mkdir -p "$trab" || falha_aviso formato || return 1
  # a gênese: o formato e cada chave; os papéis na ordem lancamentos, avisos
  jq -e -s "$JQ_CONFIANCA" "$genese" >/dev/null 2>&1 || falha_aviso formato || return 1
  jq "$JQ_ORDEM"' {n: .n, ultimo: .ultimo, chaves: [.chaves[] | {id: .id, chave: .chave, papeis: (.papeis | ordem)}]}' "$genese" >"$trab/c.json" ||
    falha_aviso formato || return 1
  while IFS=$'\t' read -r ch id; do
    chave_confere "$ch" "$id" || falha_aviso formato || return 1
  done < <(jqr '.chaves[] | "\(.chave)\t\(.id)"' "$trab/c.json")
  while :; do
    n=$(jqr .n "$trab/c.json")
    prox=$((n + 1))
    [ "$prox" -le 9999 ] || break
    nome=$(printf 'ekfrase-chave-%04d.aviso.json' "$prox")
    primeiro=
    for p in "$@"; do
      [ -f "$p/$nome" ] && [ ! -L "$p/$nome" ] && [ -f "$p/$nome.minisig" ] && [ ! -L "$p/$nome.minisig" ] || continue
      if [ -z "$primeiro" ]; then
        primeiro=$p
      elif ! cmp -s "$primeiro/$nome" "$p/$nome"; then
        CADEIA_N=$prox
        falha_aviso conflito || return 1
      fi
    done
    [ -n "$primeiro" ] || break
    CADEIA_N=$prox
    # copiados para cá antes de conferir (quem pôs o arquivo não o troca no meio); passar do tamanho já é recusa
    head -c $((AVISO_MAX + 1)) "$primeiro/$nome" >"$trab/a.json" && head -c $((AVISO_MAX + 1)) "$primeiro/$nome.minisig" >"$trab/a.minisig" ||
      falha_aviso formato || return 1
    aplicar_aviso "$trab/c.json" "$trab/a.json" "$trab/a.minisig" "$trab/novo.json" || return 1
    mv -f "$trab/novo.json" "$trab/c.json"
    CADEIA_USADOS+=("$primeiro"$'\t'"$nome")
  done
  cp "$trab/c.json" "$saida"
}
