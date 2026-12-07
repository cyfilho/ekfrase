-- SPDX-License-Identifier: AGPL-3.0-or-later
-- X9-1 (ponte 0.22.0, docs/writer/PLANO.md §15.7): escopos por capítulo na lista de membros v2.
-- `doc_membros.escopos` guarda o JSON dos escopos da conta (`NULL` = v1 / acesso amplo);
-- `doc_espacos.escopos_fechados` guarda o JSON das tags `cap:<tag>` marcadas como fechadas.
ALTER TABLE doc_membros ADD COLUMN IF NOT EXISTS escopos TEXT NULL AFTER papel;
ALTER TABLE doc_espacos ADD COLUMN IF NOT EXISTS escopos_fechados TEXT NULL AFTER bytes;
