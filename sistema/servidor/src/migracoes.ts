// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * O esquema do banco, em passos. As tabelas e as colunas têm os mesmos nomes da ponte (`ponte/sql/`), no que este
 * servidor oferece. O número do último passo aplicado fica no `user_version` do arquivo.
 *
 * Passo publicado nunca muda: mudança é passo novo no fim da lista. As datas são texto em UTC (`AAAA-MM-DD HH:MM:SS`,
 * o que o `datetime('now')` devolve).
 */
export const MIGRACOES: readonly string[] = [
  // 1 (X13-1): a conta, o "lembrar", os limites e as chaves
  `
  CREATE TABLE contas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    senha_hash TEXT NULL,
    idioma TEXT NULL,
    criada_em TEXT NOT NULL DEFAULT (datetime('now')),
    ultimo_acesso TEXT NULL,
    exclusao_pedida_em TEXT NULL,
    sessao_versao INTEGER NOT NULL DEFAULT 0,
    email_confirmado_em TEXT NULL
  ) STRICT;
  CREATE INDEX ix_contas_exclusao ON contas (exclusao_pedida_em);

  CREATE TABLE tentativas_entrada (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chave TEXT NOT NULL,
    em TEXT NOT NULL
  ) STRICT;
  CREATE INDEX ix_tentativas_chave ON tentativas_entrada (chave, em);
  CREATE INDEX ix_tentativas_em ON tentativas_entrada (em);

  CREATE TABLE lembrancas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conta_id INTEGER NOT NULL REFERENCES contas (id) ON DELETE CASCADE,
    seletor TEXT NOT NULL UNIQUE,
    validador_hash TEXT NOT NULL,
    aparelho TEXT NULL,
    criado_em TEXT NOT NULL DEFAULT (datetime('now')),
    usado_em TEXT NOT NULL DEFAULT (datetime('now'))
  ) STRICT;
  CREATE INDEX ix_lembrancas_aparelho ON lembrancas (conta_id, aparelho);
  CREATE INDEX ix_lembrancas_uso ON lembrancas (usado_em);

  CREATE TABLE id_pessoas (
    conta_id INTEGER PRIMARY KEY REFERENCES contas (id) ON DELETE CASCADE,
    endereco TEXT NOT NULL UNIQUE,
    assinar TEXT NOT NULL,
    cifrar TEXT NOT NULL,
    caixa TEXT NOT NULL,
    geracao INTEGER NOT NULL DEFAULT 1,
    kit_conferido_em TEXT NULL,
    criada_em TEXT NOT NULL DEFAULT (datetime('now'))
  ) STRICT;

  CREATE TABLE id_declaracoes (
    conta_id INTEGER NOT NULL REFERENCES contas (id) ON DELETE CASCADE,
    geracao INTEGER NOT NULL,
    declaracao TEXT NOT NULL,
    PRIMARY KEY (conta_id, geracao)
  ) STRICT;

  CREATE TABLE id_cofres (
    conta_id INTEGER PRIMARY KEY REFERENCES contas (id) ON DELETE CASCADE,
    kdf TEXT NOT NULL,
    cofre TEXT NOT NULL,
    trancado INTEGER NOT NULL DEFAULT 0,
    trocado_em TEXT NOT NULL DEFAULT (datetime('now')),
    redefinida_em TEXT NULL,
    senha_antes TEXT NULL,
    kdf_antes TEXT NULL
  ) STRICT;

  CREATE TABLE id_aparelhos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conta_id INTEGER NOT NULL REFERENCES contas (id) ON DELETE CASCADE,
    endereco TEXT NOT NULL UNIQUE,
    pessoa TEXT NOT NULL,
    certificado TEXT NOT NULL,
    nome TEXT NOT NULL,
    criado INTEGER NOT NULL,
    guarda TEXT NULL,
    revogacao TEXT NULL,
    revogado_em TEXT NULL,
    tirado_em TEXT NULL,
    registrado_em TEXT NOT NULL DEFAULT (datetime('now')),
    visto_em TEXT NOT NULL DEFAULT (datetime('now'))
  ) STRICT;
  CREATE INDEX ix_id_aparelhos_conta ON id_aparelhos (conta_id);

  CREATE TABLE id_caixa_chaves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conta_id INTEGER NOT NULL REFERENCES contas (id) ON DELETE CASCADE,
    para TEXT NOT NULL,
    contexto TEXT NOT NULL,
    caixa TEXT NOT NULL,
    de_conta INTEGER NULL,
    criada_em TEXT NOT NULL DEFAULT (datetime('now'))
  ) STRICT;
  CREATE INDEX ix_id_caixa_para ON id_caixa_chaves (conta_id, para);

  CREATE TABLE id_servidor (
    nome TEXT PRIMARY KEY,
    valor TEXT NOT NULL
  ) STRICT;
  `,
  // 2 (X13-2): os links que chegam por e-mail e o "confirme no outro aparelho"
  `
  CREATE TABLE redefinicoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conta_id INTEGER NOT NULL REFERENCES contas (id) ON DELETE CASCADE,
    codigo_hash TEXT NOT NULL UNIQUE,
    app TEXT NOT NULL,
    criada_em TEXT NOT NULL DEFAULT (datetime('now')),
    expira_em TEXT NOT NULL,
    usada_em TEXT NULL
  ) STRICT;
  CREATE INDEX ix_redefinicoes_conta ON redefinicoes (conta_id, criada_em);

  CREATE TABLE cadastros (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tipo TEXT NOT NULL,
    conta_id INTEGER NOT NULL REFERENCES contas (id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    email_antigo TEXT NULL,
    idioma TEXT NULL,
    app TEXT NOT NULL,
    codigo_hash TEXT NOT NULL UNIQUE,
    criado_em TEXT NOT NULL DEFAULT (datetime('now')),
    expira_em TEXT NOT NULL,
    usado_em TEXT NULL
  ) STRICT;
  CREATE INDEX ix_cadastros_conta ON cadastros (conta_id, tipo);

  CREATE TABLE id_pedidos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conta_id INTEGER NOT NULL REFERENCES contas (id) ON DELETE CASCADE,
    aparelho TEXT NOT NULL,
    publicas TEXT NOT NULL,
    nome TEXT NOT NULL,
    criado_em TEXT NOT NULL DEFAULT (datetime('now')),
    atendido_em TEXT NULL,
    atendido_por TEXT NULL,
    recusado INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE INDEX ix_id_pedidos_conta ON id_pedidos (conta_id, atendido_em);
  `,
];
