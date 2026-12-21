'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { DollarSign, Plus, X, Calendar, MapPin, Tag, Search, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';
import { pageApi, jsonRequest } from '@/lib/ui/pageApi';
import { useAuth } from '@/components/AuthProvider';
import { toast } from 'sonner';
import { useDeleteConfirmation } from '@/components/ui/useDeleteConfirmation';
import { useFormValidation } from '@/hooks/useFormValidation';
import { validationSchemas } from '@/lib/validation';
import { FormField } from '@/components/FormField';

interface Transaction {
    id: string;
    amount: number;
    category: string;
    description: string;
    created_at: string;
    store?: { name: string };
}

interface Store {
    id: string;
    name: string;
}

type SortKey = 'created_at' | 'description' | 'category' | 'amount';
type SortState = { key: SortKey; dir: 'asc' | 'desc' };

const controlClass = 'min-h-11 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white px-3 py-2 text-sm';
const clearClass = 'inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-300 dark:border-gray-600 px-3 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700';

function SortableHeader({ label, sortKey, sort, onSort, align = 'left', sticky }: {
    label: string;
    sortKey: SortKey;
    sort: SortState;
    onSort: (key: SortKey) => void;
    align?: 'left' | 'right';
    sticky?: boolean;
}) {
    const active = sort.key === sortKey;
    const Icon = active ? (sort.dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
        <th
            scope="col"
            aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
            className={`px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider ${align === 'right' ? 'text-right' : 'text-left'} ${sticky ? 'sticky left-0 z-30 bg-gray-50 dark:bg-gray-900' : ''}`}
        >
            <button
                type="button"
                onClick={() => onSort(sortKey)}
                className={`inline-flex min-h-11 items-center gap-2 ${align === 'right' ? 'flex-row-reverse' : ''} ${active ? 'text-gray-900 dark:text-white' : ''}`}
            >
                {label}
                <Icon size={14} aria-hidden="true" />
            </button>
        </th>
    );
}

export default function ExpensesPage() {
    const { profile } = useAuth();
    const { askToDelete, deleteDialog } = useDeleteConfirmation('¿Estás seguro de eliminar este gasto?');
    const [expenses, setExpenses] = useState<Transaction[]>([]);
    const [stores, setStores] = useState<Store[]>([]);
    const [loading, setLoading] = useState(true);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const expenseForm = useFormValidation(validationSchemas.expense, { amount: '', category: 'Insumos', description: '', store_id: '' });
    const { values: newExpense, change, errorFor, submit, isValid, submitting: createLoading } = expenseForm;

    const CATEGORIES = ['Insumos', 'Mantenimiento', 'Salarios', 'Alquiler', 'Servicios', 'Otros'];
    const [query, setQuery] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('');
    const [sort, setSort] = useState<SortState>({ key: 'created_at', dir: 'desc' });

    const hasFilters = query.trim() !== '' || categoryFilter !== '';
    const visibleExpenses = useMemo(() => {
        const term = query.trim().toLowerCase();
        const filtered = expenses.filter((expense) => {
            if (categoryFilter && expense.category !== categoryFilter) return false;
            if (!term) return true;
            return [expense.description, expense.store?.name ?? '', expense.category]
                .some((value) => value.toLowerCase().includes(term));
        });
        const direction = sort.dir === 'asc' ? 1 : -1;
        return filtered.sort((a, b) => {
            if (sort.key === 'amount') return (a.amount - b.amount) * direction;
            if (sort.key === 'created_at') return (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) * direction;
            const left = sort.key === 'category' ? a.category : a.description;
            const right = sort.key === 'category' ? b.category : b.description;
            return left.localeCompare(right, 'es') * direction;
        });
    }, [expenses, query, categoryFilter, sort]);

    const toggleSort = (key: SortKey) => setSort((current) => ({
        key,
        dir: current.key === key && current.dir === 'asc' ? 'desc' : 'asc',
    }));
    const clearFilters = () => {
        setQuery('');
        setCategoryFilter('');
    };

    const fetchData = useCallback(async () => {
        try {
            setLoading(true);
            const [{ expenses }, { stores }] = await Promise.all([
                pageApi<{ expenses: Transaction[] }>('/api/expenses'),
                pageApi<{ stores: Store[] }>('/api/stores'),
            ]);
            setExpenses(expenses);
            setStores(stores);
        } catch {
            toast.error('Error al cargar gastos');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (profile?.business_id) void fetchData();
    }, [profile?.business_id, fetchData]);

    const handleCreateExpense = async (e: React.FormEvent) => {
        await submit(e, async (normalized) => {
        try {
            await pageApi('/api/expenses', jsonRequest('POST', normalized));

            toast.success('Gasto registrado exitosamente');
            setIsModalOpen(false);
            change('amount', ''); change('category', 'Insumos'); change('description', ''); change('store_id', '');
            fetchData();
        } catch (error: unknown) {
            toast.error('Error al registrar gasto: ' + (error instanceof Error ? error.message : 'Error desconocido'));
        }
        });
    };

    const handleDeleteExpense = (id: string) => askToDelete(async () => {
        try {
            await pageApi(`/api/expenses/${id}`, { method: 'DELETE' });
            toast.success('Gasto eliminado');
            void fetchData();
        } catch {
            toast.error('Error al eliminar gasto');
        }
    });

    return (
        <div className="space-y-6">
            {deleteDialog}
            <div className="flex justify-between items-center">
                <h1 className="text-3xl font-bold text-gray-800 dark:text-white">Gastos</h1>
                <button 
                    onClick={() => setIsModalOpen(true)}
                    className="flex items-center space-x-2 bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg transition-colors shadow-lg shadow-red-600/20 active:scale-95"
                >
                    <Plus size={20} />
                    <span>Registrar Gasto</span>
                </button>
            </div>

            {loading ? (
                <div className="text-center py-10">Cargando...</div>
            ) : expenses.length === 0 ? (
                <div className="bg-white dark:bg-gray-800 rounded-xl p-12 text-center shadow-sm border border-gray-200 dark:border-gray-700">
                    <div className="bg-red-100 dark:bg-red-900/30 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 text-red-500">
                        <DollarSign size={32} />
                    </div>
                    <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">No hay gastos registrados</h3>
                    <p className="text-gray-500 dark:text-gray-400 max-w-sm mx-auto">
                        Registra los gastos operativos de tus sucursales para llevar un control financiero.
                    </p>
                </div>
            ) : (
                <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
                    <div className="flex flex-wrap items-center gap-3 p-4 border-b border-gray-200 dark:border-gray-700">
                        <div className="relative min-w-40 flex-1">
                            <Search aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                            <input
                                type="search"
                                aria-label="Buscar gastos"
                                placeholder="Descripción, sucursal o categoría…"
                                value={query}
                                maxLength={200}
                                onChange={(event) => setQuery(event.target.value)}
                                className={`${controlClass} w-full pl-10 pr-4`}
                            />
                        </div>
                        <label htmlFor="expense-category-filter" className="sr-only">Categoría</label>
                        <select
                            id="expense-category-filter"
                            value={categoryFilter}
                            onChange={(event) => setCategoryFilter(event.target.value)}
                            className={controlClass}
                        >
                            <option value="">Todas las categorías</option>
                            {CATEGORIES.map((category) => (
                                <option key={category} value={category}>{category}</option>
                            ))}
                        </select>
                        {hasFilters && (
                            <button type="button" onClick={clearFilters} className={clearClass}>Limpiar filtros</button>
                        )}
                        <span role="status" className="text-sm text-gray-500 tabular-nums">
                            {visibleExpenses.length} de {expenses.length} gastos
                        </span>
                    </div>
                    <div className="max-h-[65vh] overflow-auto" role="region" aria-label="Tabla de gastos" tabIndex={0}>
                    <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                        <thead className="sticky top-0 z-20 bg-gray-50 dark:bg-gray-900">
                            <tr>
                                <SortableHeader label="Fecha" sortKey="created_at" sort={sort} onSort={toggleSort} sticky />
                                <SortableHeader label="Descripción" sortKey="description" sort={sort} onSort={toggleSort} />
                                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Sucursal</th>
                                <SortableHeader label="Categoría" sortKey="category" sort={sort} onSort={toggleSort} />
                                <SortableHeader label="Monto" sortKey="amount" sort={sort} onSort={toggleSort} align="right" />
                                <th scope="col" className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Acciones</th>
                            </tr>
                        </thead>
                        <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                            {visibleExpenses.map((expense) => (
                                <tr key={expense.id}>
                                    <td className="sticky left-0 bg-white dark:bg-gray-800 px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400 tabular-nums">
                                        <div className="flex items-center">
                                            <Calendar size={16} className="mr-2 text-gray-400" />
                                            {new Date(expense.created_at).toLocaleDateString()}
                                        </div>
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white font-medium">
                                        {expense.description}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                                        {expense.store?.name ? (
                                            <span className="flex items-center">
                                                <MapPin size={14} className="mr-1 text-gray-400" />
                                                {expense.store.name}
                                            </span>
                                        ) : '-'}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap">
                                        <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200">
                                            {expense.category}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-bold text-red-600 dark:text-red-400">
                                        -${expense.amount.toFixed(2)}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                                        <button 
                                            onClick={() => handleDeleteExpense(expense.id)}
                                            className="text-red-600 hover:text-red-900 dark:hover:text-red-400 transition-colors"
                                        >
                                            Eliminar
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    </div>
                    {!visibleExpenses.length && (
                        <div className="p-8 text-center text-gray-500">
                            Sin resultados para estos filtros.{' '}
                            <button type="button" onClick={clearFilters} className="underline">Limpiar filtros</button>
                        </div>
                    )}
                </div>
            )}

            {/* Create Expense Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 animate-in fade-in duration-200">
                    <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-md p-6 relative shadow-xl">
                        <button 
                            onClick={() => setIsModalOpen(false)}
                            className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                        >
                            <X size={24} />
                        </button>
                        
                        <h2 className="text-2xl font-bold mb-6 text-gray-900 dark:text-white">
                            Registrar Nuevo Gasto
                        </h2>
                        
                        <form onSubmit={handleCreateExpense} className="space-y-4">
                            <FormField label="Monto" name="amount" type="number" value={newExpense.amount} onChange={value => change('amount', value)} onBlur={() => expenseForm.blur('amount')} error={errorFor('amount')} step="0.01" placeholder="0.00" required />
                            <FormField label="Descripción" name="description" value={newExpense.description} onChange={value => change('description', value)} onBlur={() => expenseForm.blur('description')} error={errorFor('description')} maxLength={500} placeholder="Ej: Compra de insumos limpieza" required />

                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Categoría</label>
                                    <div className="relative">
                                        <Tag size={18} className="absolute left-3 top-2.5 text-gray-400" />
                                        <select
                                            className="pl-10 w-full px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 outline-none focus:ring-2 focus:ring-red-500 appearance-none"
                                            value={newExpense.category}
                                            onChange={e => change('category', e.target.value)}
                                        >
                                            {CATEGORIES.map(cat => (
                                                <option key={cat} value={cat}>{cat}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Sucursal</label>
                                    <div className="relative">
                                        <MapPin size={18} className="absolute left-3 top-2.5 text-gray-400" />
                                        <select
                                            className="pl-10 w-full px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 outline-none focus:ring-2 focus:ring-red-500 appearance-none"
                                            value={newExpense.store_id}
                                            onChange={e => change('store_id', e.target.value)}
                                        >
                                            <option value="">General</option>
                                            {stores.map(store => (
                                                <option key={store.id} value={store.id}>{store.name}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                            </div>

                            <button 
                                type="submit"
                                disabled={!isValid || createLoading}
                                className="w-full mt-6 py-3 rounded-xl bg-red-600 text-white font-bold hover:bg-red-700 disabled:opacity-50 flex items-center justify-center shadow-lg shadow-red-600/20"
                            >
                                {createLoading ? <div className="animate-spin rounded-full h-5 w-5 border-2 border-white border-t-transparent" /> : 'Registrar Gasto'}
                            </button>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
