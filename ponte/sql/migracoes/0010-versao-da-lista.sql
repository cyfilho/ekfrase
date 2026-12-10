-- SPDX-License-Identifier: AGPL-3.0-or-later
-- RA-1/B2 (ponte 0.23.1): a versão da lista de membros do espaço (1 ou 2), para que escopos `NULL` ou estragados em
-- `doc_membros.escopos` só valham como acesso amplo na `v: 1`; na `v: 2` viram `[]`. O `docs/membros` grava a versão na
-- primeira entrada; aqui, os espaços que já têm lista a leem da entrada 1 do `doc_registro` (uma lista não mistura versões).
ALTER TABLE doc_espacos ADD COLUMN IF NOT EXISTS lista_v TINYINT UNSIGNED NULL AFTER escopos_fechados;
UPDATE doc_espacos e
  JOIN doc_registro r ON r.espaco_id = e.id AND r.n = 1
   SET e.lista_v = CAST(JSON_VALUE(r.entrada, '$.v') AS UNSIGNED)
 WHERE e.lista_v IS NULL AND JSON_VALUE(r.entrada, '$.v') IN ('1', '2');
