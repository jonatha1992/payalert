'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Plus, Pencil, Trash2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { useDeleteConfirmation } from '@/components/ui/useDeleteConfirmation';
import { SortableHeader, type TableSort } from '@/components/ui/SortableHeader';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { AdminPagination, type AdminPage } from '@/components/ui/AdminPagination';
import { friendlyErrorMessage } from '@/lib/ui/errorMessage';
import { pageApi } from '@/lib/ui/pageApi';

interface Business { id: string; name: string; created_at: string }
const columns = { name: 'Nombre', id: 'ID', created_at: 'Fecha de alta' };
type SortKey = keyof Business;

export default function BusinessesPage() {
    return <Suspense fallback={<TableSkeleton />}><Businesses /></Suspense>;
}

function Businesses() {
    const { askToDelete, deleteDialog } = useDeleteConfirmation('¿Estás seguro de que deseas eliminar este negocio?');
    const [data, setData] = useState<(AdminPage & { businesses: Business[] }) | null>(null);
    const [settled, setSettled] = useState<{ query: string; error: string | null } | null>(null);
    const [deleting, setDeleting] = useState(false);
    const params = useSearchParams();
    const query = params.toString();
    const loading = settled?.query !== query;
    const error = loading ? null : settled.error;
    const search = params.get('search') ?? '';
    const key = params.get('sort');
    const sort: TableSort<SortKey> = { key: key === 'name' || key === 'id' ? key : 'created_at', dir: params.get('dir') === 'asc' ? 'asc' : 'desc' };

    const requestBusinesses = useCallback((signal?: AbortSignal) => (
        pageApi<AdminPage & { businesses: Business[] }>(`/api/admin/businesses?${query}`, { signal })
            .then((result) => {
                if (signal?.aborted) return;
                setData(result);
                setSettled({ query, error: null });
            })
            .catch((cause: unknown) => {
                if (signal?.aborted) return;
                const message = friendlyErrorMessage(cause, 'No pudimos cargar los negocios.');
                setSettled({ query, error: message });
                toast.error(message);
            })
    ), [query]);

    // Impedir que una respuesta anterior a un cambio de filtros reemplace la página actual.
    const scope = useRef<{ query: string; request: AbortController } | null>(null);
    useEffect(() => {
        const request = new AbortController();
        scope.current = { query, request };
        void requestBusinesses(request.signal);
        return () => { request.abort(); scope.current = null; };
    }, [query, requestBusinesses]);

    function fetchBusinesses() {
        const current = scope.current;
        if (current?.query !== query) return;
        setSettled(null);
        return requestBusinesses(current.request.signal);
    }

    function updateParams(changes: Record<string, string>) {
        const next = new URLSearchParams(query);
        for (const [name, value] of Object.entries(changes)) {
            if (value) next.set(name, value);
            else next.delete(name);
        }
        history.pushState(null, '', `/admin/businesses?${next}`);
    }

    const handleDelete = (id: string) => askToDelete(async () => {
        setDeleting(true);
        try {
            await pageApi(`/api/admin/businesses/${id}`, { method: 'DELETE' });
            toast.success('Negocio eliminado');
            if (data?.businesses.length === 1 && data.page > 1) updateParams({ page: String(data.page - 1) });
            else await fetchBusinesses();
        } catch (cause) {
            toast.error(friendlyErrorMessage(cause, 'No se pudo eliminar el negocio.'));
        } finally {
            setDeleting(false);
        }
    });

    return (
        <section className="space-y-4">
            {deleteDialog}
            <header className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-3xl font-bold text-gray-800 dark:text-white">Negocios</h1>
                <Link href="/admin/businesses/new" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-600 px-4 text-white hover:bg-blue-700">
                    <Plus size={20} aria-hidden="true" /> Agregar negocio
                </Link>
            </header>
            <form key={search} className="flex flex-wrap items-center gap-3" onSubmit={(event) => {
                event.preventDefault();
                updateParams({ search: String(new FormData(event.currentTarget).get('search') ?? '').trim(), page: '' });
            }}>
                <input name="search" type="search" aria-label="Buscar negocios por nombre" placeholder="Buscar por nombre"
                    defaultValue={search} maxLength={120} className="min-h-11 min-w-0 rounded-lg border border-gray-300 bg-transparent px-3 dark:border-gray-600" />
                <button type="submit" className="min-h-11 px-2 text-sm underline" disabled={deleting}>Buscar</button>
                {search && <button type="button" className="min-h-11 px-2 text-sm underline" disabled={deleting} onClick={() => updateParams({ search: '', page: '' })}>Limpiar filtros</button>}
            </form>
            {error ? (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-red-50 p-4 text-red-700">
                    <span>{error}</span>
                    <button onClick={() => void fetchBusinesses()} className="inline-flex min-h-11 items-center gap-2 underline"><RefreshCw size={16} aria-hidden="true" /> Reintentar</button>
                </div>
            ) : loading && !data ? <TableSkeleton /> : data && (
                <>
                    <div className="max-h-[65vh] overflow-auto rounded-lg border border-gray-200 dark:border-gray-700" role="region" aria-label="Tabla de negocios" aria-busy={loading} tabIndex={0}>
                        <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                            <thead className="sticky top-0 z-20 bg-gray-50 dark:bg-gray-900">
                                <tr>
                                    {(Object.keys(columns) as SortKey[]).map((key) => <SortableHeader key={key} label={columns[key]} sortKey={key} sort={sort}
                                        sticky={key === 'name'} disabled={loading || deleting} onSort={(next) => updateParams({ sort: next, dir: sort.key === next && sort.dir === 'asc' ? 'desc' : 'asc', page: '' })} />)}
                                    <th scope="col" className="px-4 text-right text-xs font-medium text-gray-500 dark:text-gray-300">Acciones</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                                {data.businesses.map((business) => <tr key={business.id}>
                                    <th scope="row" className="sticky left-0 bg-white px-4 py-2 text-left text-sm font-medium dark:bg-gray-800">{business.name}</th>
                                    <td className="whitespace-nowrap px-4 py-2 font-mono text-sm">{business.id}</td>
                                    <td className="whitespace-nowrap px-4 py-2 text-sm tabular-nums">{new Date(business.created_at).toLocaleDateString('es-AR')}</td>
                                    <td className="whitespace-nowrap px-4 text-right">
                                        <Link href={`/admin/businesses/${business.id}/edit`} aria-label={`Editar ${business.name}`} title="Editar negocio"
                                            className="inline-grid size-11 place-items-center text-blue-700 dark:text-blue-300"><Pencil size={18} aria-hidden="true" /></Link>
                                        <button onClick={() => handleDelete(business.id)} disabled={deleting || loading} aria-label={`Eliminar ${business.name}`} title="Eliminar negocio"
                                            className="inline-grid size-11 place-items-center text-red-700 disabled:opacity-50 dark:text-red-300"><Trash2 size={18} aria-hidden="true" /></button>
                                    </td>
                                </tr>)}
                                {!data.businesses.length && <tr><td colSpan={4} className="p-4 text-sm text-gray-500">{search && !data.total ? 'Sin resultados para estos filtros.' : data.total ? 'No hay negocios en esta página.' : 'Todavía no cargaste negocios.'}</td></tr>}
                            </tbody>
                        </table>
                    </div>
                    <AdminPagination label="Páginas de negocios" data={data} busy={loading || deleting} onChange={(page) => updateParams({ page: String(page) })} />
                </>
            )}
        </section>
    );
}
