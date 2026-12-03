-- SPDX-License-Identifier: AGPL-3.0-or-later
-- X2: o "lembrar" de cada aparelho guarda o aparelho (o endereço dele); revogar o aparelho apaga o "lembrar" dele.
ALTER TABLE lembrancas ADD COLUMN aparelho CHAR(32) NULL;
ALTER TABLE lembrancas ADD KEY ix_lembrancas_aparelho (conta_id, aparelho);
