export type AdminPage = { page: number; pageSize: number; total: number };

const button = 'min-h-11 rounded-lg border border-gray-300 px-3 text-sm disabled:opacity-50 dark:border-gray-600';

export function AdminPagination({ label, data, busy, onChange }: {
  label: string;
  data: AdminPage;
  busy: boolean;
  onChange: (page: number) => void;
}) {
  const { page, pageSize, total } = data;
  const last = Math.max(1, Math.ceil(total / pageSize));
  return <nav aria-label={label} className="flex flex-wrap items-center gap-3">
    <button type="button" className={button} disabled={busy || page <= 1} onClick={() => onChange(Math.min(last, page - 1))}>Anterior</button>
    <span role="status" className="text-sm tabular-nums">{busy ? 'Cargando…' : `${total.toLocaleString('es-AR')} resultados · ${page <= last ? `Página ${page} de ${last}` : 'Página fuera de rango'}`}</span>
    <button type="button" className={button} disabled={busy || page >= last} onClick={() => onChange(page + 1)}>Siguiente</button>
  </nav>;
}