-- SPDX-License-Identifier: AGPL-3.0-or-later
-- X2c-4 (M1c e M1d da revisão das chaves): a corrida contra quem tem o e-mail da pessoa.
-- A espera de 72 h depois de redefinir a senha pelo e-mail (redefinida_em), com a senha e os parâmetros de antes
-- guardados para um aparelho da pessoa poder cancelar a redefinição (voltam ou somem quando o cofre abre).
ALTER TABLE id_cofres
  ADD COLUMN redefinida_em DATETIME NULL,
  ADD COLUMN senha_antes VARCHAR(255) NULL,
  ADD COLUMN kdf_antes VARCHAR(255) NULL;
-- "Tirar este aparelho" por outro aparelho da pessoa, sem a senha: sem guarda, sem sessões, sem "lembrar"; a
-- revogação de verdade (a geração nova) vem quando o cofre abrir.
ALTER TABLE id_aparelhos ADD COLUMN tirado_em DATETIME NULL;
