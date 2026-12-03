# Migrações do banco

A ponte aplica sozinha, no primeiro pedido depois de cada publicação (`ponte/src/Migracoes.php`).
Ninguém importa SQL à mão na Hostinger.

- **Tabela nova:** vai no `../esquema.sql`, com `CREATE TABLE IF NOT EXISTS`. Basta isso.
- **Mudar o que já existe** (coluna nova, índice, acerto de dados): um arquivo novo aqui,
  `NNNN-o-que-faz.sql` (o próximo número, com 4 algarismos). Roda uma vez só, em ordem de nome,
  depois do esquema. Cada comando termina com `;` no fim da linha.
- **Nunca edite uma migração já publicada:** ela não roda de novo. Escreva outra.
- Teste com `npm run conferir -- --ponte`, que monta o banco de teste do zero pelo mesmo caminho.
