// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A lista de membros de um espaço e os convites (`docs/protocolo/membros/`), com as mesmas respostas da ponte. Quem decide se uma
 * entrada vale é o `@ekfrase/sincronia`, o mesmo que o app usa para conferir a lista. Aqui fica o que só o servidor sabe: o
 * aparelho que assina é da conta que manda e continua nela, e o convite ainda vale pelo relógio daqui. A lista manda em
 * `doc_membros`, em `escopos_fechados` e em `lista_v`, que é o que as rotas dos documentos leem.
 */
import { timingSafeEqual } from 'node:crypto';
import { bytesCanonicos, doBase64url, enderecoDe } from '@ekfrase/identidade';
import {
  cabeALida,
  codigoDoSegredo,
  ENTRADAS_MAXIMO,
  idDaEntrada,
  lerEntrada,
  relerRegistroGuardado,
  type ConviteDoEspaco,
  type EntradaDeMembros,
  type EstadoDosMembros,
  type Papel,
} from '@ekfrase/sincronia';
import { acessoDe, podeVer } from './acesso.ts';
import type { Banco } from './banco.ts';
import { Recusa, type Corpo } from './http.ts';
import { exigirConta, type Pedido } from './pedido.ts';

/** Na lista `v: 2`, estes não recebem o nome uns dos outros (DEC-P097). */
const SEM_NOMES_ENTRE_SI: readonly (string | null | undefined)[] = ['comentador', 'leitor'];

interface Espaco {
  readonly id: number;
  readonly nome: string;
  readonly dono: number;
  /** O papel desta conta, ou `null` se ela ainda não é membro. */
  readonly papel: string | null;
}

const nomeValido = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v);

/** Diferente do espaço das rotas de documentos: quem aceita um convite ainda não é membro. */
function acharEspaco(b: Banco, nome: unknown, conta: number): Espaco {
  if (!nomeValido(nome)) throw new Recusa('dados');
  const l = b.linha('SELECT e.id, e.dono_conta, m.papel FROM doc_espacos e LEFT JOIN doc_membros m ON m.espaco_id = e.id AND m.conta_id = ? WHERE e.nome = ?', conta, nome);
  if (!l) throw new Recusa('espaco', 404);
  return { id: Number(l['id']), nome, dono: Number(l['dono_conta']), papel: l['papel'] as string | null };
}

/** A lista guardada, relida sem refazer as assinaturas: cada entrada foi conferida ao entrar. */
function guardada(b: Banco, espaco: number, nome: string): { readonly estado: EstadoDosMembros | null; readonly entradas: readonly unknown[] } {
  const entradas = b.linhas('SELECT entrada FROM doc_registro WHERE espaco_id = ? ORDER BY n', espaco).map((l) => JSON.parse(String(l['entrada'])) as unknown);
  const r = relerRegistroGuardado(nome, entradas);
  if (!r.ok) throw new Error(`a lista de membros do espaço ${espaco} não se lê (entrada ${r.n}: ${r.erro})`);
  return { estado: r.estado, entradas };
}

const contaDaPessoa = (b: Banco, endereco: string): number | null => b.valor('SELECT conta_id FROM id_pessoas WHERE endereco = ?', endereco) as number | null;

/**
 * Quem fez o convite ainda cuida deste espaço. A lista não sabe quando a pessoa saiu do servidor (a conta excluída, ou a que
 * recomeçou com uma pessoa nova): sem isto, um convite dela seguiria abrindo o espaço.
 */
function autorAindaCuida(b: Banco, espaco: number, c: ConviteDoEspaco): boolean {
  return (
    b.linha(`SELECT 1 FROM id_pessoas p JOIN doc_membros m ON m.conta_id = p.conta_id AND m.espaco_id = ? WHERE p.endereco = ? AND m.papel IN ('dono', 'admin')`, espaco, c.autor) !== null
  );
}

/** GET docs/membros?espaco=: a lista inteira e o que o app precisa para conferi-la e entregar chaves. */
export function listar(p: Pedido): Corpo {
  const { b, busca } = p;
  const conta = exigirConta(p);
  const esp = acharEspaco(b, busca.get('espaco'), conta);
  if (esp.papel === null) throw new Recusa('espaco', 404);
  const { estado, entradas } = guardada(b, esp.id, esp.nome);
  const pessoas = estado
    ? new Set([estado.dono.endereco, ...estado.membros.keys(), ...estado.saidas.keys()])
    : b.linhas('SELECT endereco FROM id_pessoas WHERE conta_id = ?', esp.dono).map((l) => String(l['endereco']));
  const aparelhos: Corpo[] = [];
  const declaracoes: unknown[] = [];
  const nomes: Record<string, string> = {};
  for (const pessoa of pessoas) {
    const c = contaDaPessoa(b, pessoa);
    if (c === null) continue;
    for (const a of b.linhas('SELECT certificado, revogacao FROM id_aparelhos WHERE conta_id = ? AND pessoa = ? ORDER BY id', c, pessoa)) {
      aparelhos.push({ certificado: JSON.parse(String(a['certificado'])), revogacao: a['revogacao'] === null ? null : JSON.parse(String(a['revogacao'])) });
    }
    const declaracao = b.valor('SELECT declaracao FROM id_declaracoes WHERE conta_id = ? ORDER BY geracao DESC LIMIT 1', c);
    if (declaracao !== null) declaracoes.push(JSON.parse(String(declaracao)));
    const papel = estado?.membros.get(pessoa)?.papel ?? estado?.saidas.get(pessoa)?.papel;
    const semNome = estado?.versao === 2 && c !== conta && SEM_NOMES_ENTRE_SI.includes(esp.papel) && SEM_NOMES_ENTRE_SI.includes(papel);
    if (!semNome) nomes[pessoa] = String(b.valor('SELECT nome FROM contas WHERE id = ?', c));
  }
  return { registro: entradas, aparelhos, declaracoes, nomes, papel: esp.papel };
}

// ---------- escrever ----------

/** `aceita`, quem ainda não é membro; `sair`, um membro que não é o dono; o resto, quem cuida da lista. */
function permitido(acao: EntradaDeMembros['acao'], esp: Espaco, conta: number): boolean {
  if (acao === 'aceita') return esp.papel === null;
  if (acao === 'sair') return esp.papel !== null && esp.dono !== conta;
  return esp.dono === conta || esp.papel === 'admin';
}

/** Tira a presença desta conta nos documentos que ela deixou de ver. */
function limparPresencaInvisivel(b: Banco, espaco: number, conta: number): void {
  const l = b.linha(
    'SELECT m.papel, m.escopos, e.lista_v, e.escopos_fechados FROM doc_membros m JOIN doc_espacos e ON e.id = m.espaco_id WHERE m.espaco_id = ? AND m.conta_id = ?',
    espaco,
    conta,
  );
  if (!l) return;
  const acesso = acessoDe(l);
  const dela = 'FROM doc_presenca WHERE espaco_id = ? AND aparelho IN (SELECT endereco FROM id_aparelhos WHERE conta_id = ?)';
  for (const d of b.linhas(`SELECT DISTINCT doc ${dela}`, espaco, conta)) {
    if (!podeVer(acesso, String(d['doc']))) b.executar(`DELETE ${dela} AND doc = ?`, espaco, conta, d['doc']!);
  }
}

function tirarDoEspaco(b: Banco, espaco: number, conta: number): void {
  b.executar('DELETE FROM doc_membros WHERE espaco_id = ? AND conta_id = ?', espaco, conta);
  b.executar('DELETE FROM doc_presenca WHERE espaco_id = ? AND aparelho IN (SELECT endereco FROM id_aparelhos WHERE conta_id = ?)', espaco, conta);
}

/** O que a entrada, já na lista, muda em quem vê e escreve os documentos. A conta dona fica sempre como está. */
function seguirALista(b: Banco, esp: Espaco, conta: number, e: EntradaDeMembros, estado: EstadoDosMembros): void {
  const escopos = e.v === 2 && e.escopos ? JSON.stringify(e.escopos) : null;
  if (e.n === 1) b.executar('UPDATE doc_espacos SET lista_v = ? WHERE id = ?', e.v, esp.id);
  if (e.acao === 'aceita') {
    b.executar(
      'INSERT INTO doc_membros (espaco_id, conta_id, papel, escopos) VALUES (?, ?, ?, ?) ON CONFLICT (espaco_id, conta_id) DO UPDATE SET papel = excluded.papel, escopos = excluded.escopos',
      esp.id,
      conta,
      e.papel as Papel,
      escopos,
    );
  } else if (e.acao === 'papel' || e.acao === 'sai') {
    const c = contaDaPessoa(b, enderecoDaPessoaDe(e));
    if (c === null || c === esp.dono) return;
    if (e.acao === 'sai') return tirarDoEspaco(b, esp.id, c);
    b.executar('UPDATE doc_membros SET papel = ?, escopos = ? WHERE espaco_id = ? AND conta_id = ?', e.papel as Papel, escopos, esp.id, c);
    limparPresencaInvisivel(b, esp.id, c);
  } else if (e.acao === 'sair') {
    tirarDoEspaco(b, esp.id, conta);
  } else if (e.acao === 'escopo') {
    const fechados = [...estado.fechados].sort();
    b.executar('UPDATE doc_espacos SET escopos_fechados = ? WHERE id = ?', fechados.length > 0 ? JSON.stringify(fechados) : null, esp.id);
    if (e.v === 2 && e.fechado === true) {
      for (const m of b.linhas('SELECT conta_id FROM doc_membros WHERE espaco_id = ? AND conta_id <> ?', esp.id, esp.dono)) limparPresencaInvisivel(b, esp.id, Number(m['conta_id']));
    }
  }
}

/** De quem a entrada fala (as públicas dela, já conferidas pelo `lerEntrada`). */
function enderecoDaPessoaDe(e: EntradaDeMembros): string {
  const publicas = e.pessoa as { readonly assinar: string; readonly cifrar: string };
  return enderecoDe({ assinar: doBase64url(publicas.assinar) as Uint8Array, cifrar: doBase64url(publicas.cifrar) as Uint8Array });
}

/** POST docs/membros {espaco, entrada}: a entrada seguinte da lista. */
export function escrever(p: Pedido): Corpo {
  const { b, corpo } = p;
  const conta = exigirConta(p);
  const esp = acharEspaco(b, corpo['espaco'], conta);
  const lida = lerEntrada(corpo['entrada']);
  if (!lida.ok) throw new Recusa(lida.erro);
  const { e } = lida;
  const aparelho = b.linha(
    `SELECT 1 FROM id_aparelhos a JOIN id_pessoas p ON p.conta_id = a.conta_id AND p.endereco = a.pessoa
      WHERE a.conta_id = ? AND a.endereco = ? AND a.pessoa = ? AND a.revogado_em IS NULL AND a.tirado_em IS NULL`,
    conta,
    enderecoDe(lida.autorPublicas),
    lida.autor,
  );
  if (!aparelho) throw new Recusa('aparelho', 403);
  if (!permitido(e.acao, esp, conta)) throw new Recusa('quem', 403);
  const { estado } = guardada(b, esp.id, esp.nome);
  if (estado && estado.ultimo.n >= ENTRADAS_MAXIMO) throw new Recusa('muitas', 413, { maximo: ENTRADAS_MAXIMO });
  const novo = cabeALida(estado, esp.nome, lida);
  if (!novo.ok) throw novo.erro === 'ordem' ? new Recusa('ordem', 409, { n: estado?.ultimo.n ?? 0 }) : new Recusa(novo.erro, 403);
  if (e.acao === 'aceita') {
    const convite = estado!.convites.get(e.alvo as number)!;
    if (Date.now() > convite.ate || !autorAindaCuida(b, esp.id, convite)) throw new Recusa('regra', 403);
  }
  const id = idDaEntrada(e);
  b.transacao(() => {
    b.executar('INSERT INTO doc_registro (espaco_id, n, id, acao, entrada) VALUES (?, ?, ?, ?, ?)', esp.id, e.n, id, e.acao, Buffer.from(bytesCanonicos(e as never)).toString('utf8'));
    seguirALista(b, esp, conta, e, novo.estado);
  });
  return { n: e.n, id };
}

/** POST docs/convite {espaco, n, segredo}: quem tem o link, ainda sem ser membro, vê o que precisa para entrar. */
export function verConvite(p: Pedido): Corpo {
  const { b, corpo } = p;
  const conta = exigirConta(p);
  const { espaco: nome, n, segredo } = corpo;
  if (!nomeValido(nome) || !Number.isInteger(n) || (n as number) < 2 || (n as number) > ENTRADAS_MAXIMO) throw new Recusa('dados');
  const s = typeof segredo === 'string' ? doBase64url(segredo) : null;
  const l = b.linha('SELECT id, dono_conta FROM doc_espacos WHERE nome = ?', nome);
  // o convite que não existe, o vencido e o segredo errado dão a mesma resposta
  if (s?.length !== 32 || !l) throw new Recusa('convite', 404);
  const espaco = Number(l['id']);
  const { estado, entradas } = guardada(b, espaco, nome);
  const c = estado?.convites.get(n as number);
  const vale = c && c.usado === null && !c.cancelado && Date.now() <= c.ate && timingSafeEqual(Buffer.from(c.codigo), Buffer.from(codigoDoSegredo(s))) && autorAindaCuida(b, espaco, c);
  if (!vale) throw new Recusa('convite', 404);
  return {
    dono: entradas[0],
    convite: entradas[c.n - 1],
    ultimo: estado!.ultimo,
    nome: String(b.valor('SELECT nome FROM contas WHERE id = ?', Number(l['dono_conta']))),
    membro: b.valor('SELECT papel FROM doc_membros WHERE espaco_id = ? AND conta_id = ?', espaco, conta),
  };
}
