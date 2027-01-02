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
  // 3 (X13-3): os documentos. O que cada coluna guarda está no `ponte/sql/esquema.sql`. O `bytes` é sempre a última: o SQLite
  // só passa por ele quando alguém o pede.
  `
  CREATE TABLE doc_espacos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL UNIQUE,
    dono_conta INTEGER NOT NULL REFERENCES contas (id) ON DELETE CASCADE,
    seq INTEGER NOT NULL DEFAULT 0,
    bytes INTEGER NOT NULL DEFAULT 0,
    escopos_fechados TEXT NULL,
    lista_v INTEGER NULL,
    criado_em TEXT NOT NULL DEFAULT (datetime('now'))
  ) STRICT;
  CREATE INDEX ix_doc_espacos_dono ON doc_espacos (dono_conta);

  CREATE TABLE doc_membros (
    espaco_id INTEGER NOT NULL REFERENCES doc_espacos (id) ON DELETE CASCADE,
    conta_id INTEGER NOT NULL REFERENCES contas (id) ON DELETE CASCADE,
    papel TEXT NOT NULL,
    escopos TEXT NULL,
    desde TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (espaco_id, conta_id)
  ) STRICT;
  CREATE INDEX ix_doc_membros_conta ON doc_membros (conta_id);

  CREATE TABLE doc_envelopes (
    espaco_id INTEGER NOT NULL REFERENCES doc_espacos (id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    doc TEXT NOT NULL,
    tipo INTEGER NOT NULL DEFAULT 1,
    aparelho TEXT NOT NULL,
    aseq INTEGER NOT NULL,
    id TEXT NOT NULL,
    anterior TEXT NOT NULL,
    tamanho INTEGER NOT NULL,
    partes INTEGER NOT NULL DEFAULT 0,
    conta_id INTEGER NULL,
    recebido_em TEXT NOT NULL DEFAULT (datetime('now')),
    bytes BLOB NOT NULL,
    PRIMARY KEY (espaco_id, seq),
    UNIQUE (espaco_id, doc, aparelho, aseq)
  ) STRICT;
  CREATE INDEX ix_doc_envelopes_id ON doc_envelopes (espaco_id, id);

  CREATE TABLE doc_bases (
    espaco_id INTEGER NOT NULL REFERENCES doc_espacos (id) ON DELETE CASCADE,
    doc TEXT NOT NULL,
    aparelho TEXT NOT NULL,
    aseq INTEGER NOT NULL,
    id TEXT NOT NULL,
    anterior TEXT NOT NULL,
    tamanho INTEGER NOT NULL,
    partes INTEGER NOT NULL,
    atual INTEGER NOT NULL DEFAULT 1,
    seq INTEGER NOT NULL,
    criada_em TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (espaco_id, doc, aparelho, aseq)
  ) STRICT;
  CREATE INDEX ix_doc_bases_id ON doc_bases (espaco_id, id);
  CREATE INDEX ix_doc_bases_seq ON doc_bases (espaco_id, seq);

  CREATE TABLE doc_base_pedacos (
    espaco_id INTEGER NOT NULL REFERENCES doc_espacos (id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    parte INTEGER NOT NULL,
    partes INTEGER NOT NULL,
    conta_id INTEGER NULL,
    tamanho INTEGER NOT NULL,
    criado_em TEXT NOT NULL DEFAULT (datetime('now')),
    bytes BLOB NOT NULL,
    PRIMARY KEY (espaco_id, id, parte)
  ) STRICT;
  CREATE INDEX ix_doc_pedacos_conta ON doc_base_pedacos (conta_id, tamanho);
  CREATE INDEX ix_doc_pedacos_criado ON doc_base_pedacos (criado_em);

  CREATE TABLE doc_presenca (
    espaco_id INTEGER NOT NULL REFERENCES doc_espacos (id) ON DELETE CASCADE,
    doc TEXT NOT NULL,
    aparelho TEXT NOT NULL,
    expira_em TEXT NOT NULL,
    bytes BLOB NOT NULL,
    PRIMARY KEY (espaco_id, doc, aparelho)
  ) STRICT;
  CREATE INDEX ix_doc_presenca_expira ON doc_presenca (expira_em);

  CREATE TABLE doc_uso (
    conta_id INTEGER NOT NULL REFERENCES contas (id) ON DELETE CASCADE,
    hora TEXT NOT NULL,
    bytes INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (conta_id, hora)
  ) STRICT;

  CREATE TABLE doc_apagados (
    espaco_id INTEGER NOT NULL REFERENCES doc_espacos (id) ON DELETE CASCADE,
    doc TEXT NOT NULL,
    apagado_em TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (espaco_id, doc)
  ) STRICT;

  CREATE TABLE doc_fins (
    espaco_id INTEGER NOT NULL REFERENCES doc_espacos (id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    doc TEXT NOT NULL,
    aparelho TEXT NOT NULL,
    estado INTEGER NOT NULL DEFAULT 0,
    recebido_em TEXT NOT NULL DEFAULT (datetime('now')),
    vez_em TEXT NULL,
    dito_seq INTEGER NULL,
    limpo_ate TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (espaco_id, id)
  ) STRICT;
  CREATE INDEX ix_doc_fins_doc ON doc_fins (espaco_id, doc);
  CREATE INDEX ix_doc_fins_dito ON doc_fins (espaco_id, dito_seq);
  CREATE INDEX ix_doc_fins_do_espaco ON doc_fins (espaco_id, vez_em);
  CREATE INDEX ix_doc_fins_vez ON doc_fins (vez_em);

  CREATE TABLE doc_respostas (
    espaco_id INTEGER NOT NULL REFERENCES doc_espacos (id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    doc TEXT NOT NULL,
    tipo INTEGER NOT NULL,
    fim TEXT NOT NULL,
    aparelho TEXT NOT NULL,
    PRIMARY KEY (espaco_id, id)
  ) STRICT;
  CREATE INDEX ix_doc_respostas_fim ON doc_respostas (espaco_id, fim);
  `,
  // 4 (X13-4): a lista de membros de cada espaço, a passagem do Writer, o personagem e a foto, e o inventário.
  `
  CREATE TABLE doc_registro (
    espaco_id INTEGER NOT NULL REFERENCES doc_espacos (id) ON DELETE CASCADE,
    n INTEGER NOT NULL,
    id TEXT NOT NULL,
    acao TEXT NOT NULL,
    criado_em TEXT NOT NULL DEFAULT (datetime('now')),
    entrada TEXT NOT NULL,
    PRIMARY KEY (espaco_id, n)
  ) STRICT;

  CREATE TABLE wri_migracao (
    conta_id INTEGER PRIMARY KEY REFERENCES contas (id) ON DELETE CASCADE,
    estado TEXT NOT NULL DEFAULT 'antigo',
    tentativa INTEGER NOT NULL DEFAULT 0,
    aparelho TEXT NULL,
    prazo INTEGER NOT NULL DEFAULT 0,
    feita INTEGER NULL
  ) STRICT;

  CREATE TABLE perfis (
    conta_id INTEGER PRIMARY KEY REFERENCES contas (id) ON DELETE CASCADE,
    avatar TEXT NULL,
    atualizado_em TEXT NOT NULL DEFAULT (datetime('now')),
    foto TEXT NULL
  ) STRICT;

  CREATE TABLE inventario (
    conta_id INTEGER NOT NULL REFERENCES contas (id) ON DELETE CASCADE,
    secao TEXT NOT NULL,
    item TEXT NOT NULL,
    adicionado_em TEXT NOT NULL DEFAULT (datetime('now')),
    atualizado_em TEXT NOT NULL DEFAULT (datetime('now')),
    dados TEXT NULL,
    PRIMARY KEY (conta_id, secao, item)
  ) STRICT;
  CREATE INDEX ix_inventario_item ON inventario (secao, item);
  `,

  // 5 (X13-5): com que senha cada aparelho entrou por último (a `sessao_versao` da conta naquela hora). O fio ao vivo não tem sessão, e
  // por aqui ele cai junto com elas. O aparelho de antes deste passo passa a valer quando voltar à conta.
  `
  ALTER TABLE id_aparelhos ADD COLUMN sessao_versao INTEGER NOT NULL DEFAULT -1;
  `,

  // 6 (M1): os aparelhos que entraram na conta por uma mídia e ainda não voltaram. Ficam fora da id_aparelhos porque a ficha não
  // diz a conta: com o endereço único de lá, quem achasse a mídia poderia registrar o aparelho primeiro e deixar o dono de fora.
  `
  CREATE TABLE id_entradas (
    conta_id INTEGER NOT NULL REFERENCES contas (id) ON DELETE CASCADE,
    endereco TEXT NOT NULL,
    certificado TEXT NOT NULL,
    nome TEXT NOT NULL,
    criado INTEGER NOT NULL,
    revogacao TEXT NULL,
    revogado_em TEXT NULL,
    registrado_em TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (conta_id, endereco)
  ) STRICT;
  `,

  // 7 (X13-7): até que número o aparelho pediu a poda da cadeia dele no documento: o que falta aqui até ali está coberto pela base.
  `
  ALTER TABLE doc_bases ADD COLUMN podou INTEGER NOT NULL DEFAULT 0;
  `,

  // 8 (X13-8): a conta de quem só usa este servidor como segundo caminho. Ela não tem senha, cofre nem e-mail: quem entra é o aparelho, pela
  // chave dele, e a conta de verdade fica no servidor de sempre (`rede.ts`). `id_saidas`: as pessoas trocadas por outra e os aparelhos revogados ou
  // tirados de uma conta que já não os lembra. Quem está nela não volta por esse caminho, e ela nunca se limpa.
  `
  ALTER TABLE contas ADD COLUMN pela_rede INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE id_saidas (endereco TEXT NOT NULL PRIMARY KEY) STRICT;
  `,

  // 9 (X13-9): a conta que passou a outro servidor. Aqui ela fica como a do passo 8, e isto é o que sobra da de antes: quem acerta o e-mail e a
  // senha fica sabendo para onde ela foi.
  `
  CREATE TABLE contas_mudadas (
    conta_id INTEGER PRIMARY KEY REFERENCES contas (id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE,
    senha_hash TEXT NOT NULL,
    kdf TEXT NOT NULL,
    para TEXT NOT NULL,
    mudou_em TEXT NOT NULL DEFAULT (datetime('now'))
  ) STRICT;
  `,
];
