-- SPDX-License-Identifier: AGPL-3.0-or-later
-- X13-9a (ponte 0.29.0, docs/protocolo/identidade/README.md §13, §17 e §18): a conta que muda de servidor.
-- `id_pessoas.trazida`: a pessoa já existia em outro servidor quando ganhou conta aqui. O pedido assinado que não diz o
-- servidor (a versão 1) não vale nela.
ALTER TABLE id_pessoas ADD COLUMN IF NOT EXISTS trazida TINYINT(1) NOT NULL DEFAULT 0 AFTER kit_conferido_em;
-- `cadastros.mudanca`: o cadastro pedido por uma mudança. O e-mail leva só o código, e ele só termina com uma pessoa trazida.
ALTER TABLE cadastros ADD COLUMN IF NOT EXISTS mudanca TINYINT(1) NOT NULL DEFAULT 0 AFTER curto_hash;
