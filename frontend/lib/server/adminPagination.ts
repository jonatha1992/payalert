import { ScopeError } from './scope';

function integer(raw: string | null, fallback: number) {
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!/^[0-9]+$/.test(raw) || !Number.isSafeInteger(value) || value < 1) {
    throw new ScopeError('Paginación inválida', 400);
  }
  return value;
}

export function adminPagination(params: URLSearchParams) {
  const page = integer(params.get('page'), 1);
  const pageSize = integer(params.get('pageSize'), 50);
  const end = page * pageSize - 1;
  if (pageSize > 100 || end >= 2_147_483_647) throw new ScopeError('Paginación inválida', 400);
  return { page, pageSize, from: end - pageSize + 1, end };
}

type PageResult<T> = { data: T[] | null; count: number | null; error: { code: string } | null };

export async function queryPage<T>(query: { range: (from: number, to: number) => PromiseLike<PageResult<T>> }, from: number, end: number) {
  const result = await query.range(from, end);
  if (result.error?.code === 'PGRST103' && from > 0) {
    // The client drops Content-Range on a 416. Recover the scoped count from a valid range.
    const first = await query.range(0, 0);
    if (first.error) throw first.error;
    return { rows: [], total: first.count ?? 0 };
  }
  if (result.error) throw result.error;
  return { rows: result.data ?? [], total: result.count ?? 0 };
}
