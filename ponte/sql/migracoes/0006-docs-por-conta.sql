-- SPDX-License-Identifier: AGPL-3.0-or-later
-- X4c-1 (A1 da revisão dos envelopes, docs/revisao/seguranca-envelopes.md): os pedaços de uma base que ainda não
-- terminou de chegar contam para a conta que os mandou (no máximo 2 bases incompletas e 64 MiB por conta), e a faxina
-- dos pedaços velhos acha os de mais de um dia pelo índice.
ALTER TABLE doc_base_pedacos
  ADD COLUMN conta_id INT UNSIGNED NULL,
  ADD COLUMN tamanho INT UNSIGNED NOT NULL DEFAULT 0,
  ADD KEY ix_doc_base_pedacos_conta (conta_id),
  ADD KEY ix_doc_base_pedacos_criado (criado_em);
UPDATE doc_base_pedacos SET tamanho = LENGTH(bytes);
