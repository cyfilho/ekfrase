-- SPDX-License-Identifier: AGPL-3.0-or-later
-- B7-2b (ponte 0.24.2): a conta que trocou de pessoa (chaves/pessoa) antes desta versão e continuou em `doc_membros` dos
-- espaços dos outros. A lista assinada é da pessoa: sai a conta que não tem, naquele espaço, um `aceita` da pessoa de agora.
-- A linha do dono (`papel = 'dono'`) fica.
DELETE m FROM doc_membros m
  JOIN id_pessoas p ON p.conta_id = m.conta_id
 WHERE m.papel <> 'dono'
   AND NOT EXISTS (
     SELECT 1 FROM doc_registro r
      WHERE r.espaco_id = m.espaco_id AND r.acao = 'aceita' AND JSON_VALUE(r.entrada, '$.pessoa.assinar') = p.assinar
   );
