import { reportBatches, type FetchPage } from './batches';
import type { ReportMeasure } from './aggregate';

type CsvRow = Pick<ReportMeasure, 'type' | 'amount' | 'category' | 'created_at' | 'stores'> & { description: string | null };
const date = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
const header = '\uFEFFFecha,Tipo,Monto,Categoría,Descripción,Tienda\r\n';

function csvText(text: string) {
  const safe = /^[\t\r\n]|^\s*[=+@\-＝＋＠－]/u.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

function csvLine(row: CsvRow) {
  return [
    date.format(new Date(row.created_at)), row.type === 'income' ? 'Ingreso' : 'Gasto', row.amount,
    csvText(row.category || 'Sin categoría'), csvText(row.description || ''), csvText(row.stores?.name || 'Sin tienda'),
  ].join(',') + '\r\n';
}

export async function reportCsv(fetchPage: FetchPage<CsvRow>, filename: string) {
  const batches = reportBatches(fetchPage);
  const first = await batches.next();
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(header + (first.done ? '' : first.value.map(csvLine).join(''))));
      if (first.done) controller.close();
    },
    async pull(controller) {
      try {
        const next = await batches.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value.map(csvLine).join('')));
      } catch (error) {
        console.error('[Reports CSV] Falló la lectura del siguiente lote');
        controller.error(error);
      }
    },
    async cancel() {
      await batches.return(undefined);
    },
  });
  return new Response(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
