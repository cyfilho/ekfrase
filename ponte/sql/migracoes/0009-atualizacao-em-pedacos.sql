-- SPDX-License-Identifier: AGPL-3.0-or-later
-- RA-1/M3 (ponte 0.23.0, docs/protocolo/transporte/README.md §5.6): a atualização maior que o pedaço sobe em pedaços
-- por `docs/base` com `tipo: atualizacao` (o escritor e o comentador não fazem base). Ela fica em `doc_envelopes` com
-- `bytes` vazio e `partes` > 0; os bytes ficam em `doc_base_pedacos`, pela chave `id`. O índice `(espaco_id, id)` serve
-- às consultas que perguntam se um `id` já está guardado (a faxina, as bases em trânsito, o `docs/base`).
ALTER TABLE doc_envelopes ADD COLUMN IF NOT EXISTS partes SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER bytes;
ALTER TABLE doc_envelopes ADD KEY IF NOT EXISTS ix_doc_envelopes_id (espaco_id, id);
