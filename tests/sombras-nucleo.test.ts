// SPDX-License-Identifier: MPL-2.0

/**
 * O Livro das Sombras no núcleo Yjs (`apps/biblioteca/src/grimorio/sombras-nucleo.ts`):
 * - salvar e remover feitiços do Grimório Ekfrase (favorito + anotação pessoal);
 * - criar e editar rituais próprios como documentos Yjs (`sombra`);
 * - exclusão pela lixeira de 48 h (`CicloDoEspaco` + `IndiceDoCiclo`, Regra 11) e restauração;
 * - uso offline sem conta e cópia segura para a conta Ekfrase ao entrar (`copiarPara`).
 */
import { apresentarAparelho, chaveDeCaixa, novaPessoa, novoAparelho } from '../packages/identidade/src/index.ts';
import { ArmazemMemoria, PorteiroSimples } from '../packages/sincronia/src/index.ts';
import { describe, expect, it } from 'vitest';
import { chaveCaderno } from '../apps/biblioteca/src/grimorio/dados.ts';
import { criarFeiticoVazio, type FeiticoPessoal, type FeiticoSalvo } from '../apps/biblioteca/src/grimorio/sombras.ts';
import { SombrasNoNucleo } from '../apps/biblioteca/src/grimorio/sombras-nucleo.ts';

async function abrirSombras(agora?: () => number): Promise<SombrasNoNucleo> {
  const pessoa = novaPessoa();
  const g1 = chaveDeCaixa(pessoa.kit.semente, 1).segredo;
  const ap = novoAparelho().identidade;
  const cert = apresentarAparelho(pessoa.identidade, ap, 'PC');
  const porteiro = new PorteiroSimples();
  porteiro.apresentar(cert);
  porteiro.definirPapel(pessoa.identidade.endereco, 'dono');

  return SombrasNoNucleo.ligar({
    pessoa: pessoa.identidade.endereco,
    identidade: ap,
    geracoes: () => new Map([[1, g1]]),
    armazem: new ArmazemMemoria(),
    porteiro,
    canal: null,
    caminhos: () => [],
    lider: () => null,
    ...(agora ? { agora } : {}),
  });
}

function itemSalvo(slug: string, id: string, nota: string, favorito: boolean): FeiticoSalvo {
  return {
    chave: chaveCaderno(slug, id),
    obraSlug: slug,
    obraTitulo: slug,
    feiticoId: id,
    feiticoTitulo: id,
    favorito,
    nota,
    atualizadoEm: '2026-12-28T12:00:00.000Z',
  };
}

describe('Livro das Sombras no núcleo Yjs', () => {
  it('salva feitiços do Grimório, cria rituais próprios, envia à lixeira de 48 h e restaura', async () => {
    let relogio = 1_700_000_000_000;
    const s = await abrirSombras(() => relogio);

    // 1. Feitiço salvo do Grimório
    const salvo = itemSalvo('pgm', 'PGM-IV-1', 'Usar incenso de olíbano', true);
    s.salvarFeiticoDoGrimorio(salvo);
    let snap = s.ler();
    expect(Object.keys(snap.salvos)).toHaveLength(1);
    expect(snap.salvos[salvo.chave]).toMatchObject({ obraSlug: 'pgm', feiticoId: 'PGM-IV-1', favorito: true, nota: 'Usar incenso de olíbano' });

    // 2. Ritual próprio (documento Yjs `sombra` + CicloDoEspaco)
    const base = criarFeiticoVazio();
    const r: FeiticoPessoal = {
      ...base,
      titulo: 'Invocação da Lua Nova',
      materiaisTexto: '1 vela branca\nÁgua limpa',
      passosTexto: 'Acender a vela ao pôr do sol.',
    };
    const gravado = await s.salvarProprio(r);

    snap = s.ler();
    expect(snap.proprios).toHaveLength(1);
    expect(snap.proprios[0]?.titulo).toBe('Invocação da Lua Nova');
    expect(s.ciclo.lixeira()).toHaveLength(0);

    // 3. Apagar vai para a lixeira de 48 h do CicloDoEspaco (nunca some de imediato)
    relogio += 1000;
    await s.apagarProprio(gravado.id);
    expect(s.ler().proprios).toHaveLength(0);
    expect(s.ciclo.lixeira()).toHaveLength(1);
    expect(s.ciclo.lixeira()[0]?.doc).toBe(gravado.id);

    // 4. Restaurar da lixeira traz o ritual de volta intacto
    relogio += 1000;
    await s.restaurarProprio(gravado.id);
    expect(s.ciclo.lixeira()).toHaveLength(0);
    expect(s.ler().proprios).toHaveLength(1);
    expect(s.ler().proprios[0]?.materiaisTexto).toContain('vela branca');

    await s.fechar();
  });

  it('leva rituais escritos offline sem conta para a conta Ekfrase ao entrar', async () => {
    const offline = await abrirSombras();
    const conta = await abrirSombras();

    const salvo = itemSalvo('aradia', 'AR-01', 'Nota offline', false);
    offline.salvarFeiticoDoGrimorio(salvo);
    const ritual: FeiticoPessoal = {
      ...criarFeiticoVazio(),
      titulo: 'Ritual Offline',
      passosTexto: 'Meditar em silêncio.',
    };
    await offline.salvarProprio(ritual);

    await offline.copiarPara(conta);

    const snapConta = conta.ler();
    expect(Object.keys(snapConta.salvos)).toHaveLength(1);
    expect(snapConta.salvos[salvo.chave]?.nota).toBe('Nota offline');
    expect(snapConta.proprios).toHaveLength(1);
    expect(snapConta.proprios[0]?.titulo).toBe('Ritual Offline');

    await offline.fechar();
    await conta.fechar();
  });
});
