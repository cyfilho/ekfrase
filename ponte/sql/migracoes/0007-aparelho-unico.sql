-- SPDX-License-Identifier: AGPL-3.0-or-later
-- X4c-3 (M4 da revisão dos envelopes, docs/revisao/seguranca-envelopes.md): um aparelho, uma conta. O endereço do
-- aparelho passa a ser único no banco inteiro; antes era único só por conta, e num espaço de duas contas a linha que o
-- banco devolvesse primeiro decidia o papel do aparelho. Das linhas repetidas fica a mais nova. Pode rodar de novo
-- sem mal (o banco instalado do zero já nasce com o índice pelo esquema.sql).
DELETE a FROM id_aparelhos a JOIN id_aparelhos b ON b.endereco = a.endereco AND b.id > a.id;
ALTER TABLE id_aparelhos ADD UNIQUE KEY IF NOT EXISTS uq_id_aparelhos_endereco (endereco);
