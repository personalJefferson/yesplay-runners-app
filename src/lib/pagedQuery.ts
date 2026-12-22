// Carregamento paginado do Supabase.
//
// O PostgREST devolve no máximo 1.000 linhas por consulta quando não há
// range explícito. Com dezenas de alunos e planilhas de dezembro +
// janeiro publicadas, os treinos passam de 1.000 e o corte escondia
// planilhas inteiras da tela — foi assim que a planilha nova de janeiro
// não apareceu no seletor "Planilha do aluno de origem" da cópia
// (relato de Jefferson em 2026-12-22). Aqui a consulta anda em páginas
// até vir uma página incompleta, trazendo tudo.

export interface PagedResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

/**
 * Busca todas as páginas de uma consulta. `fetchPage(from, to)` deve
 * aplicar `.range(from, to)` numa consulta com ordenação estável
 * (terminando num campo único, ex.: id), para nenhuma linha repetir
 * nem ficar de fora entre páginas.
 */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<PagedResult<T>>,
  pageSize = 1000,
): Promise<PagedResult<T>> {
  const all: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) return { data: null, error };
    const rows = data || [];
    all.push(...rows);
    if (rows.length < pageSize) return { data: all, error: null };
  }
}
