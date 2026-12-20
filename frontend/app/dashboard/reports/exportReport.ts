import { toast } from 'sonner';
import type { ReportData, ReportFilters } from './reportData';

export function exportReportCsv(transactions: ReportData['transactions'], filters: ReportFilters) {
  const headers = ['Fecha', 'Tipo', 'Monto', 'Categoría', 'Descripción', 'Tienda'];
  const rows = transactions.map((t) => [
    new Date(t.created_at).toLocaleDateString('es-AR'),
    t.type === 'income' ? 'Ingreso' : 'Gasto',
    t.amount,
    t.category || 'Sin categoría',
    t.description || '',
    t.stores?.name || 'Sin tienda',
  ]);

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `reporte-${filters.startDate}-${filters.endDate}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);

  toast.success('Reporte exportado a CSV');
}
