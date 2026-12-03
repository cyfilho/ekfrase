-- SPDX-License-Identifier: AGPL-3.0-or-later
-- X2c-2 (o §5 da revisão das chaves): quando o e-mail da conta foi confirmado (pelo link ou pelo código que chegou
-- nele). As contas de antes ficam com NULL: "Minha conta" pede a confirmação. A tabela `cadastros` nasce no esquema.sql.
ALTER TABLE contas ADD COLUMN email_confirmado_em DATETIME NULL DEFAULT NULL;
