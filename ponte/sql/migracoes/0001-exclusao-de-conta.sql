-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Excluir a propria conta (como no Persis): o pedido desativa a conta e comeca a contar 7 dias;
-- entrar de novo nesse prazo desfaz; passado o prazo, a ponte apaga a conta e tudo o que e dela.
ALTER TABLE contas ADD COLUMN exclusao_pedida_em DATETIME NULL;
ALTER TABLE contas ADD KEY ix_contas_exclusao (exclusao_pedida_em);
