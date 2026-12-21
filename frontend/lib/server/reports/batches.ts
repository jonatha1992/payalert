const BATCH_SIZE = 1_000;

export type FetchPage<T> = (from: number, to: number) => Promise<{ rows: T[]; total: number | null }>;

export async function* reportBatches<T>(fetchPage: FetchPage<T>) {
  let total: number | null = null;
  let from = 0;
  do {
    const page = await fetchPage(from, from + BATCH_SIZE - 1);
    total ??= page.total;
    if (total === null) throw new Error('Falta el total de transacciones del reporte');
    if (page.rows.length === 0) {
      if (from < total) throw new Error('El intervalo cambió durante la lectura del reporte');
      return;
    }
    yield page.rows;
    // PostgREST puede aplicar un límite menor al rango solicitado.
    from += page.rows.length;
  } while (from < total);
}
