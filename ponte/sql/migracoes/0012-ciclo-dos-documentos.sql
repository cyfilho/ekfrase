-- SPDX-License-Identifier: AGPL-3.0-or-later
-- AP-2 (ponte 0.25.0, docs/protocolo/ciclo/ §8): o tipo do envelope guardado (1 atualização, 5 fim, 6 volta, 7 ciente).
-- Tudo o que já existe é atualização. As tabelas `doc_fins` e `doc_respostas` são novas e estão no esquema.sql.
ALTER TABLE doc_envelopes ADD COLUMN IF NOT EXISTS tipo TINYINT UNSIGNED NOT NULL DEFAULT 1 AFTER doc;
