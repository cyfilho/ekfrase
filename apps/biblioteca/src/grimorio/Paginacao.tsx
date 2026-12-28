// SPDX-License-Identifier: MPL-2.0

/**
 * Paginação reutilizável (50 feitiços por página) com botões de navegação e resumo de faixa.
 */
import { t } from '../textos.ts';

export const FEITICOS_POR_PAGINA = 50;

function montarPaginas(atual: number, totalPaginas: number): (number | '...')[] {
  if (totalPaginas <= 7) {
    return Array.from({ length: totalPaginas }, (_, i) => i + 1);
  }
  const itens: (number | '...')[] = [1];
  const ini = Math.max(2, atual - 1);
  const fim = Math.min(totalPaginas - 1, atual + 1);
  if (ini > 2) itens.push('...');
  for (let p = ini; p <= fim; p++) itens.push(p);
  if (fim < totalPaginas - 1) itens.push('...');
  itens.push(totalPaginas);
  return itens;
}

export function Paginacao({
  pagina,
  totalItens,
  porPagina = FEITICOS_POR_PAGINA,
  aoMudar,
}: {
  pagina: number;
  totalItens: number;
  porPagina?: number;
  aoMudar: (novaPagina: number) => void;
}) {
  const totalPaginas = Math.max(1, Math.ceil(totalItens / porPagina));
  const pagSegura = Math.min(Math.max(1, pagina), totalPaginas);
  const de = totalItens === 0 ? 0 : (pagSegura - 1) * porPagina + 1;
  const ate = Math.min(totalItens, pagSegura * porPagina);

  if (totalItens === 0) return null;

  const numeros = montarPaginas(pagSegura, totalPaginas);

  return (
    <nav class="grim-paginacao" aria-label={t('grimorio.paginacao.navegacao')}>
      <span class="dica grim-paginacao-resumo">
        {t('grimorio.paginacao.resumo', {
          de,
          ate,
          total: totalItens,
          pagina: pagSegura,
          paginas: totalPaginas,
        })}
      </span>

      {totalPaginas > 1 && (
        <div class="grim-paginacao-botoes">
          <button type="button" class="botao pequeno" disabled={pagSegura <= 1} onClick={() => aoMudar(1)} aria-label={t('grimorio.paginacao.primeira')} title={t('grimorio.paginacao.primeira')}>
            «
          </button>
          <button type="button" class="botao pequeno" disabled={pagSegura <= 1} onClick={() => aoMudar(pagSegura - 1)}>
            {t('grimorio.paginacao.anterior')}
          </button>

          {numeros.map((item, idx) =>
            item === '...' ? (
              <span key={`el-${idx}`} class="grim-paginacao-elipse" aria-hidden="true">
                …
              </span>
            ) : (
              <button key={item} type="button" class={item === pagSegura ? 'botao principal pequeno' : 'botao pequeno'} aria-current={item === pagSegura ? 'page' : undefined} onClick={() => aoMudar(item)}>
                {item}
              </button>
            ),
          )}

          <button type="button" class="botao pequeno" disabled={pagSegura >= totalPaginas} onClick={() => aoMudar(pagSegura + 1)}>
            {t('grimorio.paginacao.proxima')}
          </button>
          <button type="button" class="botao pequeno" disabled={pagSegura >= totalPaginas} onClick={() => aoMudar(totalPaginas)} aria-label={t('grimorio.paginacao.ultima')} title={t('grimorio.paginacao.ultima')}>
            »
          </button>
        </div>
      )}
    </nav>
  );
}
