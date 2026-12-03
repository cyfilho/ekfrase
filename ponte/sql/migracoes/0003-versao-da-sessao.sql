-- SPDX-License-Identifier: AGPL-3.0-or-later
-- X2c-1 (A1 da revisão das chaves): a versão da sessão. Sobe ao redefinir ou trocar a senha, excluir a conta e começar
-- uma pessoa nova; a sessão aberta com a versão de antes cai (Sessao::contaId).
ALTER TABLE contas ADD COLUMN sessao_versao INT UNSIGNED NOT NULL DEFAULT 0;
-- (M9) As declarações de cada geração da chave de caixa (a tabela nasce no esquema.sql): as de agora entram aqui.
INSERT IGNORE INTO id_declaracoes (conta_id, geracao, declaracao) SELECT conta_id, geracao, caixa FROM id_pessoas;
