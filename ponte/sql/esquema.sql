-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Esquema da ponte Ekfrase. Só ACRESCENTA: pode ser importado de novo sem perder
-- dado (CREATE ... IF NOT EXISTS). Mudança de esquema = acrescentar aqui.

CREATE TABLE IF NOT EXISTS contas (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nome VARCHAR(150) NOT NULL,
  email VARCHAR(190) NOT NULL,
  senha_hash VARCHAR(255) NULL,
  idioma VARCHAR(16) NULL,
  criada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultimo_acesso DATETIME NULL,
  legado_vernakula_id INT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_contas_email (email),
  UNIQUE KEY uq_contas_legado (legado_vernakula_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS organizacoes (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nome VARCHAR(150) NOT NULL,
  slug VARCHAR(80) NOT NULL,
  criada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_organizacoes_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Uma pessoa pode ter vários papéis na mesma organização (como no Vernákula antigo).
CREATE TABLE IF NOT EXISTS membros (
  organizacao_id INT UNSIGNED NOT NULL,
  conta_id INT UNSIGNED NOT NULL,
  papel ENUM('admin', 'coord_geral', 'coordenacao', 'docente', 'discente') NOT NULL,
  desde DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (organizacao_id, conta_id, papel),
  KEY ix_membros_conta (conta_id),
  CONSTRAINT fk_membros_org FOREIGN KEY (organizacao_id) REFERENCES organizacoes (id) ON DELETE CASCADE,
  CONSTRAINT fk_membros_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Erros de senha recentes; a chave é um hash de e-mail+IP (o e-mail não fica gravado).
CREATE TABLE IF NOT EXISTS tentativas_entrada (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  chave CHAR(64) NOT NULL,
  em DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_tentativas_chave (chave, em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Arquivos enviados (PDF, áudio, vídeo, slides, imagens). O disco guarda pelo
-- hash do conteúdo, FORA da pasta pública; quem entrega é a ponte, conferindo
-- a organização. Cada envio é uma linha (com o seu nome); o mesmo conteúdo
-- ocupa o disco uma vez só.
CREATE TABLE IF NOT EXISTS arquivos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  organizacao_id INT UNSIGNED NOT NULL,
  sha256 CHAR(64) NOT NULL,
  caminho VARCHAR(120) NOT NULL,
  nome_original VARCHAR(255) NOT NULL,
  mime VARCHAR(120) NOT NULL,
  grupo VARCHAR(20) NOT NULL,
  tamanho BIGINT UNSIGNED NOT NULL,
  enviado_por INT UNSIGNED NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_arquivos_org_hash (organizacao_id, sha256),
  CONSTRAINT fk_arquivos_org FOREIGN KEY (organizacao_id) REFERENCES organizacoes (id) ON DELETE CASCADE,
  CONSTRAINT fk_arquivos_conta FOREIGN KEY (enviado_por) REFERENCES contas (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Textos da escola: a troca que uma organização fez num texto-padrão do app, por
-- idioma. Só a diferença fica aqui; apagar a linha volta ao padrão (locales/).
CREATE TABLE IF NOT EXISTS textos_escola (
  organizacao_id INT UNSIGNED NOT NULL,
  idioma VARCHAR(16) NOT NULL,
  chave VARCHAR(150) NOT NULL,
  texto TEXT NOT NULL,
  alterado_por INT UNSIGNED NULL,
  alterado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (organizacao_id, idioma, chave),
  CONSTRAINT fk_textos_org FOREIGN KEY (organizacao_id) REFERENCES organizacoes (id) ON DELETE CASCADE,
  CONSTRAINT fk_textos_conta FOREIGN KEY (alterado_por) REFERENCES contas (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- "Esqueci a senha": o link leva um código; aqui fica só o HASH dele. Vale 60
-- minutos e uma vez só; usar um invalida os outros abertos da mesma conta.
CREATE TABLE IF NOT EXISTS redefinicoes (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  conta_id INT UNSIGNED NOT NULL,
  codigo_hash CHAR(64) NOT NULL,
  app VARCHAR(40) NOT NULL,
  criada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expira_em DATETIME NOT NULL,
  usada_em DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_redefinicoes_codigo (codigo_hash),
  KEY ix_redefinicoes_conta (conta_id, criada_em),
  CONSTRAINT fk_redefinicoes_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Login persistente (13/11/2026): um "lembrar" por aparelho. O cookie leva
-- seletor:validador; aqui fica só o hash do validador. Sair apaga a linha;
-- trocar ou redefinir a senha apaga as da conta. Vale 400 dias sem uso.
CREATE TABLE IF NOT EXISTS lembrancas (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  conta_id INT UNSIGNED NOT NULL,
  seletor CHAR(24) NOT NULL,
  validador_hash CHAR(64) NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  usado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lembrancas_seletor (seletor),
  KEY ix_lembrancas_conta (conta_id),
  KEY ix_lembrancas_uso (usado_em),
  CONSTRAINT fk_lembrancas_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A equipe do Ekfrase: quem cuida do SITE (lê os feedbacks de todos os apps).
-- Não é papel de escola. A primeira conta do site entra sozinha (abaixo e em
-- conta/primeira); outras pessoas, só por aqui, à mão.
CREATE TABLE IF NOT EXISTS equipe_ekfrase (
  conta_id INT UNSIGNED NOT NULL,
  desde DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (conta_id),
  CONSTRAINT fk_equipe_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO equipe_ekfrase (conta_id) SELECT id FROM contas ORDER BY id LIMIT 1;

-- Os arquivos de cada pessoa na nuvem, por app (os mundos do Maker: .ekfrase).
-- Só a dona vê. O disco guarda pelo hash, fora da pasta pública (documentos/).
CREATE TABLE IF NOT EXISTS documentos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  conta_id INT UNSIGNED NOT NULL,
  app VARCHAR(40) NOT NULL,
  nome VARCHAR(255) NOT NULL,
  caminho VARCHAR(160) NOT NULL,
  tamanho BIGINT UNSIGNED NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_documentos_conta (conta_id, app, atualizado_em),
  CONSTRAINT fk_documentos_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Feedback (como o do Persis): um erro ou uma ideia, mandado de qualquer app pelo
-- balão do topo, com o print da tela se a pessoa quiser. Quem não entrou também
-- manda (conta_id nulo; limite por IP, guardado só como hash). A equipe lê.
CREATE TABLE IF NOT EXISTS feedback (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  conta_id INT UNSIGNED NULL,
  app VARCHAR(40) NOT NULL,
  tipo ENUM('erro', 'ideia') NOT NULL DEFAULT 'erro',
  situacao ENUM('novo', 'analise', 'resolvido', 'arquivado') NOT NULL DEFAULT 'novo',
  mensagem TEXT NOT NULL,
  pagina VARCHAR(255) NULL,
  aparelho VARCHAR(80) NULL,
  instalado TINYINT(1) NOT NULL DEFAULT 0,
  navegador VARCHAR(255) NULL,
  tela VARCHAR(20) NULL,
  contato VARCHAR(190) NULL,
  ip_hash CHAR(64) NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolvido_em DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_feedback_situacao (situacao, criado_em),
  KEY ix_feedback_ip (ip_hash, criado_em),
  CONSTRAINT fk_feedback_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS feedback_imagens (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  feedback_id INT UNSIGNED NOT NULL,
  papel ENUM('print', 'anexo') NOT NULL,
  caminho VARCHAR(160) NOT NULL,
  mime VARCHAR(40) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_feedback_imagens (feedback_id),
  CONSTRAINT fk_feedback_imagens FOREIGN KEY (feedback_id) REFERENCES feedback (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- O histórico de cada feedback (FB-0045/0046): cada mudança de situação (com o comentário de
-- quem reabriu ou de quem resolveu) e cada edição do texto (guarda o texto de antes).
-- `origem` 'claude' = marcado por quem corrigiu, pelo token (feedback/solucionar).
CREATE TABLE IF NOT EXISTS feedback_historico (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  feedback_id INT UNSIGNED NOT NULL,
  tipo ENUM('situacao', 'edicao') NOT NULL,
  de_situacao VARCHAR(20) NULL,
  para_situacao VARCHAR(20) NULL,
  texto_anterior TEXT NULL,
  comentario TEXT NULL,
  origem ENUM('equipe', 'claude') NOT NULL DEFAULT 'equipe',
  conta_id INT UNSIGNED NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_feedback_historico (feedback_id, id),
  CONSTRAINT fk_feedback_historico FOREIGN KEY (feedback_id) REFERENCES feedback (id) ON DELETE CASCADE,
  CONSTRAINT fk_feedback_historico_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- O perfil de cada pessoa no Ekfrase (DEC-P050): o personagem do modo jogo
-- (JSON com as escolhas: pele, cabelo, roupa…) e a foto de perfil (imagem
-- pequena, já reduzida no navegador, guardada como data URL).
CREATE TABLE IF NOT EXISTS perfis (
  conta_id INT UNSIGNED NOT NULL,
  avatar TEXT NULL,
  foto MEDIUMTEXT NULL,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (conta_id),
  CONSTRAINT fk_perfis_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- O inventário de cada pessoa (DEC-P049/P050), por seção ('livros' por enquanto).
-- É também o registro de quais livros estão nos inventários. `dados` guarda o
-- que é da pessoa naquele item (no livro: onde parou e as anotações), em JSON.
CREATE TABLE IF NOT EXISTS inventario (
  conta_id INT UNSIGNED NOT NULL,
  secao VARCHAR(40) NOT NULL,
  item VARCHAR(80) NOT NULL,
  dados MEDIUMTEXT NULL,
  adicionado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (conta_id, secao, item),
  KEY ix_inventario_item (secao, item),
  CONSTRAINT fk_inventario_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Escolas pedidas pelos usuários (DEC-P059): quem tem conta Ekfrase pede o
-- cadastro de uma escola; a equipe Ekfrase aprova (cria a organização e quem
-- pediu vira administração + coordenação geral) ou recusa, com motivo.
CREATE TABLE IF NOT EXISTS pedidos_escola (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  conta_id INT UNSIGNED NOT NULL,
  nome VARCHAR(150) NOT NULL,
  cidade VARCHAR(150) NOT NULL,
  mensagem TEXT NOT NULL,
  situacao ENUM('aberto', 'aprovado', 'recusado') NOT NULL DEFAULT 'aberto',
  motivo TEXT NULL,
  organizacao_id INT UNSIGNED NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decidido_em DATETIME NULL,
  decidido_por INT UNSIGNED NULL,
  PRIMARY KEY (id),
  KEY ix_pedidos_situacao (situacao, criado_em),
  KEY ix_pedidos_conta (conta_id, criado_em),
  CONSTRAINT fk_pedidos_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE,
  CONSTRAINT fk_pedidos_org FOREIGN KEY (organizacao_id) REFERENCES organizacoes (id) ON DELETE SET NULL,
  CONSTRAINT fk_pedidos_decidiu FOREIGN KEY (decidido_por) REFERENCES contas (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Escola arquivada pela equipe: some das listas de quem é membro (os dados ficam).
CREATE TABLE IF NOT EXISTS organizacoes_arquivadas (
  organizacao_id INT UNSIGNED NOT NULL,
  em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  por INT UNSIGNED NULL,
  PRIMARY KEY (organizacao_id),
  CONSTRAINT fk_arquivadas_org FOREIGN KEY (organizacao_id) REFERENCES organizacoes (id) ON DELETE CASCADE,
  CONSTRAINT fk_arquivadas_conta FOREIGN KEY (por) REFERENCES contas (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Os cursos de uma escola (Inglês, Espanhol…) e, em cada um, as turmas.
CREATE TABLE IF NOT EXISTS cursos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  organizacao_id INT UNSIGNED NOT NULL,
  nome VARCHAR(100) NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_cursos_org (organizacao_id, nome),
  CONSTRAINT fk_cursos_org FOREIGN KEY (organizacao_id) REFERENCES organizacoes (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS turmas (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  curso_id INT UNSIGNED NOT NULL,
  nome VARCHAR(100) NOT NULL,
  criada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_turmas_curso (curso_id, nome),
  CONSTRAINT fk_turmas_curso FOREIGN KEY (curso_id) REFERENCES cursos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Quem está em cada turma, e como (a mesma pessoa pode dar aula numa e estudar noutra).
CREATE TABLE IF NOT EXISTS matriculas (
  turma_id INT UNSIGNED NOT NULL,
  conta_id INT UNSIGNED NOT NULL,
  papel ENUM('docente', 'discente') NOT NULL,
  desde DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (turma_id, conta_id, papel),
  KEY ix_matriculas_conta (conta_id),
  CONSTRAINT fk_matriculas_turma FOREIGN KEY (turma_id) REFERENCES turmas (id) ON DELETE CASCADE,
  CONSTRAINT fk_matriculas_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- O cadastro feito pela coordenação fica PENDENTE aqui até a pessoa abrir o
-- convite do e-mail e entrar com uma conta Ekfrase (nova ou a que já tem).
-- O link leva um código; aqui fica só o HASH dele. Vale 14 dias (reenviar renova).
CREATE TABLE IF NOT EXISTS convites (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  organizacao_id INT UNSIGNED NOT NULL,
  nome VARCHAR(150) NOT NULL,
  email VARCHAR(190) NOT NULL,
  papel ENUM('docente', 'discente') NOT NULL,
  turma_id INT UNSIGNED NULL,
  codigo_hash CHAR(64) NOT NULL,
  idioma VARCHAR(16) NULL,
  convidado_por INT UNSIGNED NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  enviado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expira_em DATETIME NOT NULL,
  aceito_em DATETIME NULL,
  aceito_por INT UNSIGNED NULL,
  fechado_em DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_convites_codigo (codigo_hash),
  KEY ix_convites_org (organizacao_id, aceito_em, fechado_em),
  KEY ix_convites_email (email),
  CONSTRAINT fk_convites_org FOREIGN KEY (organizacao_id) REFERENCES organizacoes (id) ON DELETE CASCADE,
  CONSTRAINT fk_convites_turma FOREIGN KEY (turma_id) REFERENCES turmas (id) ON DELETE SET NULL,
  CONSTRAINT fk_convites_quem FOREIGN KEY (convidado_por) REFERENCES contas (id) ON DELETE SET NULL,
  CONSTRAINT fk_convites_aceitou FOREIGN KEY (aceito_por) REFERENCES contas (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Ekfrase Writer (docs/writer/PLANO.md, seção 5): a sincronização da escrita.
-- wri_contas guarda, por conta, o contador de gravações (seq) e o espaço usado
-- (bytes). Toda gravação trava esta linha primeiro (SELECT ... FOR UPDATE) e só
-- a solta no COMMIT: é isso que faz o seq de uma conta aparecer sempre em ordem
-- (ver ponte/src/Escrita.php).
CREATE TABLE IF NOT EXISTS wri_contas (
  conta_id INT UNSIGNED NOT NULL,
  seq BIGINT UNSIGNED NOT NULL DEFAULT 0,
  bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (conta_id),
  CONSTRAINT fk_wri_contas_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Uma tabela para as cinco coleções (historias, capitulos, cenas, ideias,
-- personagens). O servidor não lê o que vai em dados (JSON em texto, gravado
-- como chegou). id = UUID v7 do aparelho e versao = relógio híbrido (HLC), os
-- dois comparados byte a byte (ascii_bin). A chave é (conta, id): o mesmo id em
-- outra conta é outra linha. seq vem do contador da conta e muda a cada
-- gravação aceita, por isso é único dentro da conta. apagado = lápide (a linha
-- fica, para os outros aparelhos saberem que o registro foi apagado).
CREATE TABLE IF NOT EXISTS wri_registros (
  conta_id INT UNSIGNED NOT NULL,
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  colecao VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  versao CHAR(27) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  apagado TINYINT(1) NOT NULL DEFAULT 0,
  dados LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  tamanho INT UNSIGNED NOT NULL,
  seq BIGINT UNSIGNED NOT NULL,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (conta_id, id),
  UNIQUE KEY uq_wri_registros_seq (conta_id, seq),
  CONSTRAINT fk_wri_registros_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- X8 (docs/writer/PLANO.md §14.6 e §14.7, ponte 0.21.0): a passagem dos textos do Writer ao núcleo. A ponte é o
-- árbitro: só UM aparelho da conta migra de cada vez. estado = 'antigo' (o formato de antes; também depois de desistir
-- ou de o prazo vencer), 'migrando' (a tentativa, o aparelho e o prazo, em milissegundos; enquanto isso, escrita/enviar
-- responde `migrando`) ou 'nucleo' (feita: escrita/enviar responde `migrou`). 30 dias depois de `feita`, o wri_registros
-- da conta é apagado (limpa_em).
CREATE TABLE IF NOT EXISTS wri_migracao (
  conta_id INT UNSIGNED NOT NULL,
  estado VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'antigo',
  tentativa BIGINT UNSIGNED NOT NULL DEFAULT 0,
  aparelho CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
  prazo BIGINT UNSIGNED NOT NULL DEFAULT 0,
  feita BIGINT UNSIGNED NULL,
  limpa_em DATETIME NULL,
  PRIMARY KEY (conta_id),
  KEY ix_wri_migracao_limpar (estado, limpa_em, feita),
  CONSTRAINT fk_wri_migracao_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------------------------------------
-- X2 (ARQUITETURA §5 e §7.4): a identidade por chaves. A ponte guarda e confere; nunca vê a senha nem a
-- semente da pessoa. Uma conta "com chaves" tem uma linha em id_cofres (e contas.senha_hash é o password_hash
-- da chave de ENTRAR); sem ela, a conta ainda entra do jeito de antes e troca no próximo login.

-- A pessoa de cada conta: as públicas e a declaração (assinada) da geração atual da chave de caixa.
CREATE TABLE IF NOT EXISTS id_pessoas (
  conta_id INT UNSIGNED NOT NULL,
  endereco CHAR(32) NOT NULL,
  assinar CHAR(43) NOT NULL,
  cifrar CHAR(43) NOT NULL,
  caixa TEXT NOT NULL,
  geracao INT UNSIGNED NOT NULL DEFAULT 1,
  kit_conferido_em DATETIME NULL,
  trazida TINYINT(1) NOT NULL DEFAULT 0,
  criada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (conta_id),
  UNIQUE KEY uq_id_pessoas_endereco (endereco),
  CONSTRAINT fk_id_pessoas_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Todas as declarações da chave de caixa da pessoa, uma por geração (X2c-1, M9): o aparelho confere com elas a geração
-- que chega na caixa de entrada (a de id_pessoas.caixa é só a última).
CREATE TABLE IF NOT EXISTS id_declaracoes (
  conta_id INT UNSIGNED NOT NULL,
  geracao INT UNSIGNED NOT NULL,
  declaracao TEXT NOT NULL,
  PRIMARY KEY (conta_id, geracao),
  CONSTRAINT fk_id_declaracoes_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Os parâmetros da senha de agora (o que conta/parametros devolve) e o cofre (cifrado no aparelho). trancado = 1:
-- a senha foi redefinida pelo e-mail e o cofre ainda é o da senha antiga.
CREATE TABLE IF NOT EXISTS id_cofres (
  conta_id INT UNSIGNED NOT NULL,
  kdf VARCHAR(255) NOT NULL,
  cofre TEXT NOT NULL,
  trancado TINYINT(1) NOT NULL DEFAULT 0,
  trocado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (conta_id),
  CONSTRAINT fk_id_cofres_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Os aparelhos da pessoa: o certificado (assinado por ela), a revogação e a guarda (a metade da guarda
-- dividida: sem ela, a cópia da semente que o aparelho guarda não abre; revogar apaga).
CREATE TABLE IF NOT EXISTS id_aparelhos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  conta_id INT UNSIGNED NOT NULL,
  endereco CHAR(32) NOT NULL,
  pessoa CHAR(32) NOT NULL,
  certificado TEXT NOT NULL,
  nome VARCHAR(255) NOT NULL,
  criado BIGINT UNSIGNED NOT NULL,
  guarda CHAR(43) NULL,
  revogacao TEXT NULL,
  revogado_em DATETIME NULL,
  registrado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  visto_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_id_aparelhos (conta_id, endereco),
  UNIQUE KEY uq_id_aparelhos_endereco (endereco),
  KEY ix_id_aparelhos_endereco (endereco),
  CONSTRAINT fk_id_aparelhos_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Os aparelhos que entraram na conta por uma mídia e ainda não voltaram (M1): a ficha assinada por eles e o certificado sem a
-- assinatura deles. Ficam fora da id_aparelhos porque a ficha não diz a conta: com o endereço único de lá, quem achasse a mídia
-- poderia registrar o aparelho primeiro e deixar o dono de fora.
CREATE TABLE IF NOT EXISTS id_entradas (
  conta_id INT UNSIGNED NOT NULL,
  endereco CHAR(32) NOT NULL,
  certificado TEXT NOT NULL,
  nome VARCHAR(255) NOT NULL,
  criado BIGINT UNSIGNED NOT NULL,
  revogacao TEXT NULL,
  revogado_em DATETIME NULL,
  registrado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (conta_id, endereco),
  CONSTRAINT fk_id_entradas_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A caixa de entrada de chaves: caixas (cifradas para um aparelho) que esperam por ele. Hoje, de um aparelho da
-- pessoa para outro (a geração nova da chave de caixa, a semente do "confirme no outro aparelho"); na X4, as
-- chaves de documento dos convites.
CREATE TABLE IF NOT EXISTS id_caixa_chaves (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  conta_id INT UNSIGNED NOT NULL,
  para CHAR(32) NOT NULL,
  contexto VARCHAR(255) NOT NULL,
  caixa MEDIUMTEXT NOT NULL,
  de_conta INT UNSIGNED NULL,
  criada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_id_caixa_para (conta_id, para),
  CONSTRAINT fk_id_caixa_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- "Confirme no outro aparelho": o aparelho novo (de uma conta com o cofre trancado) pede; um aparelho já usado
-- atende (entrega a semente numa caixa) ou recusa. Vale 15 minutos.
CREATE TABLE IF NOT EXISTS id_pedidos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  conta_id INT UNSIGNED NOT NULL,
  aparelho CHAR(32) NOT NULL,
  publicas VARCHAR(255) NOT NULL,
  nome VARCHAR(255) NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atendido_em DATETIME NULL,
  atendido_por CHAR(32) NULL,
  recusado TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY ix_id_pedidos_conta (conta_id, atendido_em),
  CONSTRAINT fk_id_pedidos_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Um segredo sorteado do servidor (os parâmetros falsos de conta/parametros), se os segredos não tiverem um.
CREATE TABLE IF NOT EXISTS id_servidor (
  nome VARCHAR(40) NOT NULL,
  valor CHAR(64) NOT NULL,
  PRIMARY KEY (nome)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- X2c-2 (docs/revisao/seguranca-chaves.md §5): o que espera o link ou o código que chegou no e-mail.
-- tipo: 'conta' (criar conta: o passo 2 pede a senha), 'confirmar' (a conta de antes confirma o e-mail dela),
-- 'email' (trocar o e-mail: só vale depois do link no novo) e 'desfazer' (o "não fui eu" que chega no e-mail antigo).
-- codigo_hash = sha256 do código do link (64 hex); curto_hash = sha256 do e-mail + o código de 8 letras (a tela que
-- ficou esperando e o Writer OS), com `tentativas` (5 erros e o cadastro não vale mais).
CREATE TABLE IF NOT EXISTS cadastros (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  tipo VARCHAR(10) NOT NULL,
  conta_id INT UNSIGNED NULL,
  email VARCHAR(190) NOT NULL,
  email_antigo VARCHAR(190) NULL,
  nome VARCHAR(150) NOT NULL DEFAULT '',
  idioma VARCHAR(16) NULL,
  app VARCHAR(40) NOT NULL,
  codigo_hash CHAR(64) NOT NULL,
  curto_hash CHAR(64) NULL,
  mudanca TINYINT(1) NOT NULL DEFAULT 0,
  tentativas INT UNSIGNED NOT NULL DEFAULT 0,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expira_em DATETIME NOT NULL,
  usado_em DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cadastros_codigo (codigo_hash),
  KEY ix_cadastros_email (email, criado_em),
  KEY ix_cadastros_conta (conta_id),
  CONSTRAINT fk_cadastros_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- X4 (ARQUITETURA §7.4): os documentos do núcleo (packages/sincronia) na nuvem, como caixa postal cega. A ponte guarda
-- e repassa os envelopes cifrados (docs/protocolo/envelopes/) sem abrir: confere só a forma, a assinatura do aparelho
-- (sodium) e se a pessoa do aparelho é membro do espaço com papel que escreve. Os ids (espaço, documento, envelope)
-- diferenciam maiúsculas: ascii_bin.
-- Um espaço: quem participa de um conjunto de documentos. `seq` é o contador do servidor (o cursor de docs/mudancas):
-- toda gravação trava esta linha primeiro, e é isso que garante que o `seq` aparece em ordem. `bytes` = a cota.
-- `lista_v` (RA-1/B2): a versão da lista de membros (1 ou 2; `NULL` enquanto não há lista). Só na 1 os escopos `NULL`
-- de `doc_membros` valem acesso amplo.
CREATE TABLE IF NOT EXISTS doc_espacos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nome VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  dono_conta INT UNSIGNED NOT NULL,
  seq BIGINT UNSIGNED NOT NULL DEFAULT 0,
  bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  escopos_fechados TEXT NULL,
  lista_v TINYINT UNSIGNED NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_doc_espacos_nome (nome),
  KEY ix_doc_espacos_dono (dono_conta),
  CONSTRAINT fk_doc_espacos_dono FOREIGN KEY (dono_conta) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Quem é membro de cada espaço e com que papel (os PAPEIS do packages/sincronia). Quem criou é o dono; desde a X6b, a
-- lista assinada (doc_registro, docs/membros) põe, muda e tira os outros.
CREATE TABLE IF NOT EXISTS doc_membros (
  espaco_id INT UNSIGNED NOT NULL,
  conta_id INT UNSIGNED NOT NULL,
  papel VARCHAR(16) NOT NULL,
  escopos TEXT NULL,
  desde DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (espaco_id, conta_id),
  KEY ix_doc_membros_conta (conta_id),
  CONSTRAINT fk_doc_membros_espaco FOREIGN KEY (espaco_id) REFERENCES doc_espacos (id) ON DELETE CASCADE,
  CONSTRAINT fk_doc_membros_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Os envelopes (atualizações), um por (documento, aparelho, aseq): aseq é o lugar na cadeia do aparelho; seq, o do
-- servidor. O id é o SHA-256 do envelope (base64url) e o anterior, o id do envelope aseq − 1 ('' no primeiro).
-- A atualização maior que o pedaço (RA-1/M3, migração 0009) fica aqui com `bytes` vazio e `partes` > 0: os bytes dela
-- ficam em `doc_base_pedacos`, pela chave `id`, como os de uma base.
-- `tipo` (AP-2, migração 0012): 1 atualização, 5 fim, 6 volta, 7 ciente (docs/protocolo/ciclo/).
CREATE TABLE IF NOT EXISTS doc_envelopes (
  espaco_id INT UNSIGNED NOT NULL,
  seq BIGINT UNSIGNED NOT NULL,
  doc VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  tipo TINYINT UNSIGNED NOT NULL DEFAULT 1,
  aparelho CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  aseq INT UNSIGNED NOT NULL,
  id CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  anterior VARCHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  tamanho INT UNSIGNED NOT NULL,
  bytes MEDIUMBLOB NOT NULL,
  partes SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  conta_id INT UNSIGNED NULL,
  recebido_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (espaco_id, seq),
  UNIQUE KEY uq_doc_envelopes_cadeia (espaco_id, doc, aparelho, aseq),
  KEY ix_doc_envelopes_id (espaco_id, id),
  CONSTRAINT fk_doc_envelopes_espaco FOREIGN KEY (espaco_id) REFERENCES doc_espacos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- As bases (o estado inteiro de um documento, um envelope do tipo base): uma por (documento, aparelho, aseq). Só a
-- última de cada documento (atual = 1) guarda os pedaços; as de antes ficam como marca na cadeia do aparelho.
CREATE TABLE IF NOT EXISTS doc_bases (
  espaco_id INT UNSIGNED NOT NULL,
  doc VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  aparelho CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  aseq INT UNSIGNED NOT NULL,
  id CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  anterior VARCHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  tamanho INT UNSIGNED NOT NULL,
  partes SMALLINT UNSIGNED NOT NULL,
  atual TINYINT(1) NOT NULL DEFAULT 1,
  podou INT UNSIGNED NOT NULL DEFAULT 0,
  seq BIGINT UNSIGNED NOT NULL,
  criada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (espaco_id, doc, aparelho, aseq),
  KEY ix_doc_bases_atual (espaco_id, doc, atual),
  CONSTRAINT fk_doc_bases_espaco FOREIGN KEY (espaco_id) REFERENCES doc_espacos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Os pedaços de uma base (até 1 MiB cada, por causa do max_allowed_packet), pelo id do envelope inteiro; também os de
-- uma atualização grande (RA-1/M3), guardada em doc_envelopes com `partes` > 0. Os pedaços que não viraram base nem
-- atualização guardada somem depois de um dia. A migração 0006 põe conta_id e tamanho (quem mandou e quanto: os que
-- ainda estão chegando contam para a conta).
CREATE TABLE IF NOT EXISTS doc_base_pedacos (
  espaco_id INT UNSIGNED NOT NULL,
  id CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  parte SMALLINT UNSIGNED NOT NULL,
  partes SMALLINT UNSIGNED NOT NULL,
  bytes MEDIUMBLOB NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (espaco_id, id, parte),
  CONSTRAINT fk_doc_base_pedacos_espaco FOREIGN KEY (espaco_id) REFERENCES doc_espacos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A presença (quem está com qual documento aberto, os cursores): o último aviso de cada aparelho em cada documento,
-- cifrado. Vale 30 s; nunca entra no histórico.
CREATE TABLE IF NOT EXISTS doc_presenca (
  espaco_id INT UNSIGNED NOT NULL,
  doc VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  aparelho CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  bytes BLOB NOT NULL,
  expira_em DATETIME NOT NULL,
  PRIMARY KEY (espaco_id, doc, aparelho),
  KEY ix_doc_presenca_expira (espaco_id, expira_em),
  CONSTRAINT fk_doc_presenca_espaco FOREIGN KEY (espaco_id) REFERENCES doc_espacos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- O que cada conta mandou às rotas docs/* em cada hora (R2e, X4c-1): acima do limite, `devagar` 429. As horas de
-- antes saem na faxina.
CREATE TABLE IF NOT EXISTS doc_uso (
  conta_id INT UNSIGNED NOT NULL,
  hora DATETIME NOT NULL,
  bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (conta_id, hora),
  CONSTRAINT fk_doc_uso_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- X6b: a lista de membros de cada espaço (docs/protocolo/membros/): as entradas assinadas, em ordem, no JSON canônico em
-- que chegaram (o id é o SHA-256 delas). A ponte confere cada uma antes de guardar e segue a lista em doc_membros.
CREATE TABLE IF NOT EXISTS doc_registro (
  espaco_id INT UNSIGNED NOT NULL,
  n INT UNSIGNED NOT NULL,
  id CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  acao VARCHAR(10) NOT NULL,
  entrada MEDIUMTEXT NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (espaco_id, n),
  CONSTRAINT fk_doc_registro_espaco FOREIGN KEY (espaco_id) REFERENCES doc_espacos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- X7-1b (ponte 0.18.0): os documentos que a dona apagou de um espaço (docs/apagar com doc). Os envelopes, as bases e a
-- presença deles saem; fica só a marca, para que um aparelho atrasado não mande o documento de volta (`apagado`). O
-- nome de um documento apagado nunca volta a valer naquele espaço.
CREATE TABLE IF NOT EXISTS doc_apagados (
  espaco_id INT UNSIGNED NOT NULL,
  doc VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  apagado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (espaco_id, doc),
  CONSTRAINT fk_doc_apagados_espaco FOREIGN KEY (espaco_id) REFERENCES doc_espacos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- AP-2 (ponte 0.25.0, docs/protocolo/ciclo/ §8): os fins de cada documento (ponte/src/Ciclo.php). O envelope assinado fica
-- em doc_envelopes; aqui, em que pé ele está. `aparelho` vazio = o fim feito pelo servidor (o docs/apagar de antes).
-- `estado`: 0 na lixeira, 1 desfeito por uma volta, 2 definitivo (o conteúdo ainda está saindo), 3 definitivo e limpo,
-- 4 a lápide saiu. `vez_em`: quando a faxina olha de novo (NULL = nunca mais). `dito_seq`: o contador do espaço em que ele
-- virou definitivo (docs/mudancas avisa por ele). `limpo_ate`: no fim do espaço inteiro, o último documento já limpo.
-- A linha fica depois que o envelope sai: quem o mandar outra vez recebe `repetido`.
CREATE TABLE IF NOT EXISTS doc_fins (
  espaco_id INT UNSIGNED NOT NULL,
  id CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  doc VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  aparelho CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  estado TINYINT UNSIGNED NOT NULL DEFAULT 0,
  recebido_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  vez_em DATETIME NULL,
  dito_seq BIGINT UNSIGNED NULL,
  limpo_ate VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  PRIMARY KEY (espaco_id, id),
  KEY ix_doc_fins_doc (espaco_id, doc),
  KEY ix_doc_fins_dito (espaco_id, dito_seq),
  KEY ix_doc_fins_vez (vez_em),
  CONSTRAINT fk_doc_fins_espaco FOREIGN KEY (espaco_id) REFERENCES doc_espacos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- As voltas (tipo 6) e os cientes (tipo 7), cada um com o fim que cita. A volta pode chegar antes do fim dela.
CREATE TABLE IF NOT EXISTS doc_respostas (
  espaco_id INT UNSIGNED NOT NULL,
  id CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  doc VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  tipo TINYINT UNSIGNED NOT NULL,
  fim CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  aparelho CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (espaco_id, id),
  KEY ix_doc_respostas_fim (espaco_id, fim),
  CONSTRAINT fk_doc_respostas_espaco FOREIGN KEY (espaco_id) REFERENCES doc_espacos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- P1 (ponte 0.19.0): os apps que cada pessoa usa, em ordem (o painel da equipe). `ordem` é um CONTADOR por conta (o
-- app aberto por último tem o maior), nunca uma data: o painel mostra a ordem dos apps sem dizer quando.
CREATE TABLE IF NOT EXISTS conta_apps (
  conta_id INT UNSIGNED NOT NULL,
  app VARCHAR(40) NOT NULL,
  ordem INT UNSIGNED NOT NULL,
  PRIMARY KEY (conta_id, app),
  CONSTRAINT fk_conta_apps_conta FOREIGN KEY (conta_id) REFERENCES contas (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- P2 (ponte 0.20.0): as visitas, sem cookie (ponte/src/Visitas.php). Nenhuma coluna de hora, IP, navegador ou endereço
-- completo. `visitante` é o código do DIA (o sal do dia some no dia seguinte); `rede` só segura o limite por IP no dia.
-- Os eventos crus ficam 90 dias; cada dia que acaba vira `visitas_totais` (para sempre).
CREATE TABLE IF NOT EXISTS visitas (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  dia DATE NOT NULL,
  visitante CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  rede CHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  pagina VARCHAR(124) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  origem VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  aparelho ENUM('celular', 'computador') NOT NULL,
  interno TINYINT(1) NOT NULL DEFAULT 0,
  KEY idx_visitas_dia (dia, interno),
  KEY idx_visitas_visitante (dia, visitante),
  KEY idx_visitas_rede (dia, rede)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- O sal de cada dia (`visitante`, apagado na virada) e o das contas ativas (`contas`, um só).
CREATE TABLE IF NOT EXISTS visitas_sal (
  nome VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  dia DATE NOT NULL,
  sal CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (nome, dia)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Usuários ativos: o dia e um código embaralhado da conta (nunca a página nem a hora); some em 30 dias.
CREATE TABLE IF NOT EXISTS visitas_ativos (
  dia DATE NOT NULL,
  conta CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  interno TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (dia, conta)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Os totais de cada dia que acabou: `fora` sem a equipe e os testes, `tudo` com eles; `dia` (o dia inteiro, com os
-- ativos), `pagina`, `origem` ('' = direto) e `aparelho`.
CREATE TABLE IF NOT EXISTS visitas_totais (
  dia DATE NOT NULL,
  escopo ENUM('fora', 'tudo') NOT NULL,
  tipo ENUM('dia', 'pagina', 'origem', 'aparelho') NOT NULL,
  chave VARCHAR(124) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  visitantes INT UNSIGNED NOT NULL,
  vistas INT UNSIGNED NOT NULL,
  ativos INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (dia, escopo, tipo, chave)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS visitas_fechados (
  dia DATE NOT NULL PRIMARY KEY
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
