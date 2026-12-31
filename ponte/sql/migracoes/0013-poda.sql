-- SPDX-License-Identifier: AGPL-3.0-or-later
-- X13-7 (ponte 0.28.0, docs/protocolo/envelopes/README.md §3.1): até que número o aparelho pediu a poda da cadeia dele no
-- documento. De 1 a `podou`, o que não está em `doc_envelopes` está coberto pela base.
ALTER TABLE doc_bases ADD COLUMN IF NOT EXISTS podou INT UNSIGNED NOT NULL DEFAULT 0 AFTER atual;
