// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * As chaves da conta (o mesmo contrato do `ponte/src/Chaves.php`): o pacote que o app manda ao criar a conta e o estado
 * que volta para ele. Tudo o que é assinado se confere com o `@ekfrase/identidade`, o mesmo código do app.
 */
import {
  canonico,
  conferirAssinatura,
  conferirCertificado,
  conferirCofreAssinado,
  conferirDeclaracaoDeCaixa,
  CONTEXTO_SESSAO,
  doBase64url,
  lerCofre,
  paraBase64url,
  publicasParaJson,
  ARGON2ID_PADRAO,
  type AparelhoConferido,
  type ChavesPublicas,
  type Cofre,
  type ValorCanonico,
} from '@ekfrase/identidade';
import type { Banco } from './banco.ts';
import { Recusa, type Corpo } from './http.ts';
import { guardarEntrar, salFalso } from './segredo.ts';
import type { Sessao } from './sessao.ts';

/** Depois de "esqueci a senha", o que é da pessoa espera este tempo (M1c da ponte). */
export const ESPERA_HORAS = 72;

type Certificado = Extract<AparelhoConferido, { ok: true }>;

export interface Pacote {
  readonly entrar: string;
  readonly cofre: Cofre;
  readonly pessoa: string;
  readonly publicas: ChavesPublicas;
  readonly caixa: string;
  readonly certificado: Certificado;
  readonly certificadoJson: string;
  readonly guarda: string;
}

const CAMPOS_DO_PACOTE = ['entrar', 'cofre', 'assinatura_cofre', 'caixa', 'certificado', 'guarda', 'prova'];
const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

const base64urlCom = (x: unknown, tamanho: number): Uint8Array | null => {
  const b = typeof x === 'string' && x.length <= 2 * tamanho ? doBase64url(x) : null;
  return b?.length === tamanho ? b : null;
};

/** O pacote que veio no pedido. Sem ele, mas com uma senha: um app de antes (`versao`). */
export function pacoteDoPedido(corpo: Corpo): unknown {
  if (ehObjeto(corpo['chaves'])) return corpo['chaves'];
  throw new Recusa(corpo['senha'] != null || corpo['nova'] != null ? 'versao' : 'chaves');
}

/** Confere o pacote inteiro (formato, assinaturas, a prova sobre o desafio desta sessão). Não grava nada. */
export function lerPacote(b: Banco, s: Sessao, p: unknown): Pacote {
  if (!ehObjeto(p) || Object.keys(p).length !== CAMPOS_DO_PACOTE.length || !CAMPOS_DO_PACOTE.every((c) => Object.hasOwn(p, c))) throw new Recusa('chaves');
  const cofre = lerCofre(p['cofre']);
  const caixa = conferirDeclaracaoDeCaixa(p['caixa']);
  const certificado = conferirCertificado(p['certificado']);
  const prova = base64urlCom(p['prova'], 64);
  if (!base64urlCom(p['entrar'], 32) || !base64urlCom(p['guarda'], 32) || !cofre || !caixa || !certificado.ok || !prova) throw new Recusa('chaves');
  if (caixa.geracao !== 1 || certificado.pessoa !== caixa.pessoa) throw new Recusa('chaves');
  if (typeof p['assinatura_cofre'] !== 'string' || !conferirCofreAssinado(caixa.publicasDaPessoa.assinar, cofre, p['assinatura_cofre'])) throw new Recusa('chaves');
  if (!conferirAssinatura(certificado.publicas.assinar, CONTEXTO_SESSAO, new TextEncoder().encode(s.desafio), prova)) throw new Recusa('chaves');
  const conta = s.contaId() ?? 0;
  // aparelho novo só com a prova de posse (o certificado versão 2); a 1 é de um app de antes
  if (!certificado.posse && b.linha('SELECT 1 FROM id_aparelhos WHERE conta_id = ? AND endereco = ?', conta, certificado.aparelho) === null) throw new Recusa('versao');
  if (b.linha('SELECT 1 FROM id_aparelhos WHERE endereco = ? AND conta_id <> ?', certificado.aparelho, conta) !== null) throw new Recusa('aparelho_alheio', 409);
  return {
    entrar: p['entrar'] as string,
    cofre,
    pessoa: caixa.pessoa,
    publicas: caixa.publicasDaPessoa,
    caixa: canonico(p['caixa'] as ValorCanonico),
    certificado,
    certificadoJson: canonico(p['certificado'] as ValorCanonico),
    guarda: p['guarda'] as string,
  };
}

/** Grava as chaves de uma conta que acabou de nascer (dentro da transação de quem chama). */
export function gravarPacoteNovo(b: Banco, conta: number, k: Pacote): void {
  if (b.linha('SELECT 1 FROM id_pessoas WHERE endereco = ?', k.pessoa) !== null) throw new Recusa('chaves', 409);
  // também o aparelho da conta em que esta sessão já estava: um aparelho é de uma conta só
  if (b.linha('SELECT 1 FROM id_aparelhos WHERE endereco = ?', k.certificado.aparelho) !== null) throw new Recusa('aparelho_alheio', 409);
  const publicas = publicasParaJson(k.publicas);
  b.executar('INSERT INTO id_pessoas (conta_id, endereco, assinar, cifrar, caixa, geracao) VALUES (?, ?, ?, ?, ?, 1)', conta, k.pessoa, publicas.assinar, publicas.cifrar, k.caixa);
  b.executar('INSERT INTO id_declaracoes (conta_id, geracao, declaracao) VALUES (?, 1, ?)', conta, k.caixa);
  b.executar('INSERT INTO id_cofres (conta_id, kdf, cofre) VALUES (?, ?, ?)', conta, canonico(k.cofre.kdf), canonico(k.cofre));
  b.executar('UPDATE contas SET senha_hash = ? WHERE id = ?', guardarEntrar(k.entrar), conta);
  const c = k.certificado;
  b.executar(
    'INSERT INTO id_aparelhos (conta_id, endereco, pessoa, certificado, nome, criado, guarda) VALUES (?, ?, ?, ?, ?, ?, ?)',
    conta,
    c.aparelho,
    c.pessoa,
    k.certificadoJson,
    c.nome,
    c.criado,
    k.guarda,
  );
}

/** Os parâmetros do Argon2id de um e-mail. Sem conta, saem parâmetros falsos, com a mesma cara e sempre os mesmos. */
export function parametrosDe(b: Banco, email: string): unknown {
  const kdf = b.valor('SELECT f.kdf FROM id_cofres f JOIN contas c ON c.id = f.conta_id WHERE c.email = ?', email);
  const falso = { alg: 'argon2id', ...ARGON2ID_PADRAO, sal: paraBase64url(salFalso(b, email)) };
  return typeof kdf === 'string' ? JSON.parse(kdf) : falso;
}

/** O que o app precisa saber das chaves da conta em que está. */
export function estadoDasChaves(b: Banco, s: Sessao, conta: number): Corpo {
  const l = b.linha(
    `SELECT f.kdf, f.cofre, f.trancado, unixepoch(f.redefinida_em) AS em, unixepoch(f.redefinida_em, ?) AS ate, unixepoch('now') AS agora,
            p.endereco, p.assinar, p.cifrar, p.caixa, p.geracao, p.kit_conferido_em
       FROM id_cofres f JOIN id_pessoas p ON p.conta_id = f.conta_id WHERE f.conta_id = ?`,
    `+${ESPERA_HORAS} hours`,
    conta,
  );
  if (!l) throw new Error(`a conta ${conta} está sem chaves`); // toda conta daqui nasce com elas
  const trancado = l['trancado'] === 1;
  const redefinida = trancado && l['em'] !== null;
  return {
    antiga: false,
    kdf: JSON.parse(String(l['kdf'])),
    pessoa: { endereco: l['endereco'], assinar: l['assinar'], cifrar: l['cifrar'] },
    // o cofre trancado (o da senha de antes) não sai: quem redefiniu pelo e-mail tentaria adivinhar a senha antiga sem limite
    cofre: trancado ? null : JSON.parse(String(l['cofre'])),
    trancado,
    redefinida_em: redefinida ? Number(l['em']) * 1000 : null,
    espera_ate: redefinida && Number(l['ate']) > Number(l['agora']) ? Number(l['ate']) * 1000 : null,
    caixa: JSON.parse(String(l['caixa'])),
    geracao: l['geracao'],
    kit_conferido: l['kit_conferido_em'] !== null,
    aparelho: s.aparelho,
    desafio: s.desafio,
  };
}

/** O aparelho não é desta conta, foi revogado ou foi tirado. */
export function aparelhoForaDaConta(b: Banco, conta: number, aparelho: string): boolean {
  return b.linha('SELECT 1 FROM id_aparelhos WHERE conta_id = ? AND endereco = ? AND revogado_em IS NULL AND tirado_em IS NULL', conta, aparelho) === null;
}

/** "Sair": o aparelho sai da conta. O revogado fica na lista, para ninguém o apresentar de novo. */
export function sairDoAparelho(b: Banco, conta: number, aparelho: string): void {
  b.transacao(() => {
    b.executar('DELETE FROM id_aparelhos WHERE conta_id = ? AND endereco = ? AND revogado_em IS NULL', conta, aparelho);
    b.executar('DELETE FROM id_caixa_chaves WHERE conta_id = ? AND para = ?', conta, aparelho);
  });
}
