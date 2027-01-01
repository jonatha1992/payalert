import { useState } from 'react';
import { ArrowDown, ArrowDownRight, ArrowUp, ArrowUpRight, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { formatCurrency, type ReportListing } from './reportData';
import { plural } from '@/lib/utils';
import type { ListOptions } from './useReport';

const pageButton = 'inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-300 px-3 text-sm text-gray-700 enabled:hover:bg-gray-50 aria-disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:enabled:hover:bg-gray-700';
type Props = { data: ReportListing; options: ListOptions; loading: boolean; onChange: (options: ListOptions) => void };

export function TransactionsTab({ data, options, loading, onChange }: Props) {
  const [searchTerm, setSearchTerm] = useState(options.search);
  const { page, pageSize, total } = data.pagination;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const SortIcon = options.sort === 'asc' ? ArrowUp : ArrowDown;

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm overflow-hidden">
      <form className="flex flex-wrap items-center gap-3 p-4 border-b border-gray-200 dark:border-gray-700" onSubmit={(event) => {
        event.preventDefault();
        if (!loading) onChange({ ...options, page: 1, search: searchTerm.trim() });
      }}>
        <div className="relative min-w-40 flex-1">
          <Search aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            type="search"
            name="search"
            aria-label="Buscar transacciones"
            placeholder="Descripción, categoría o tienda…"
            value={searchTerm}
            maxLength={200}
            onChange={(event) => setSearchTerm(event.target.value)}
            className="w-full min-h-11 pl-10 pr-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
          />
        </div>
        <button type="submit" disabled={loading} className={`${pageButton} disabled:opacity-50`}>Buscar</button>
        {options.search && (
          <button type="button" disabled={loading} className={`${pageButton} disabled:opacity-50`} onClick={() => {
            setSearchTerm('');
            onChange({ ...options, page: 1, search: '' });
          }}>Limpiar filtros</button>
        )}
        <span role="status" className="text-sm text-gray-500 tabular-nums">
          {loading ? 'Cargando transacciones…' : plural(total, 'transacción', 'transacciones')}
        </span>
      </form>

      <div className="max-h-[65vh] overflow-auto" role="region" aria-label="Tabla de transacciones" tabIndex={0} aria-busy={loading}>
        <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
          <thead className="sticky top-0 z-20 bg-gray-50 dark:bg-gray-900">
            <tr>
              <th aria-sort={options.sort === 'asc' ? 'ascending' : 'descending'} className="sticky left-0 bg-gray-50 dark:bg-gray-900 px-6 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                <button type="button" aria-disabled={loading} className="inline-flex min-h-11 items-center gap-2" onClick={() => {
                  if (!loading) onChange({ ...options, page: 1, sort: options.sort === 'asc' ? 'desc' : 'asc' });
                }}>Fecha <SortIcon size={14} aria-hidden="true" /></button>
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Tipo
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Descripción
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Categoría
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Tienda
              </th>
              <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                Monto
              </th>
            </tr>
          </thead>
          <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
            {data.transactions.map((transaction) => (
              <tr key={transaction.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                <td className="sticky left-0 bg-white dark:bg-gray-800 px-6 py-4 whitespace-nowrap text-sm text-gray-500 tabular-nums">
                  {new Date(transaction.created_at).toLocaleDateString('es-AR')}
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                    transaction.type === 'income'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}>
                    {transaction.type === 'income' ? (
                      <ArrowUpRight size={12} className="mr-1" />
                    ) : (
                      <ArrowDownRight size={12} className="mr-1" />
                    )}
                    {transaction.type === 'income' ? 'Ingreso' : 'Gasto'}
                  </span>
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                  {transaction.description || 'Sin descripción'}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                  {transaction.category || 'Sin categoría'}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                  {transaction.stores?.name || 'Sin tienda'}
                </td>
                <td className={`px-6 py-4 whitespace-nowrap text-sm text-right font-medium ${
                  transaction.type === 'income' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                }`}>
                  {transaction.type === 'income' ? '+' : '-'}
                  {formatCurrency(transaction.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!data.transactions.length && (
        <div className="p-8 text-center text-gray-500">
          {total ? 'No hay transacciones en esta página.' : 'Sin resultados para estos filtros.'}
        </div>
      )}
      {total > 0 && (
        <nav aria-label="Páginas de transacciones" className="flex flex-wrap items-center gap-3 p-4">
          <button type="button" className={pageButton} aria-disabled={loading || page <= 1} onClick={() => {
            if (!loading && page > 1) onChange({ ...options, page: Math.min(page - 1, pageCount) });
          }}><ChevronLeft aria-hidden="true" size={16} /> Anterior</button>
          <span role="status" className="text-sm tabular-nums text-gray-600 dark:text-gray-300">Página {page} de {pageCount}</span>
          <button type="button" className={pageButton} aria-disabled={loading || page >= pageCount} onClick={() => {
            if (!loading && page < pageCount) onChange({ ...options, page: page + 1 });
          }}>Siguiente <ChevronRight aria-hidden="true" size={16} /></button>
        </nav>
      )}
    </div>
  );
}
