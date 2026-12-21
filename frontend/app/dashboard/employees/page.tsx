'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Users, UserPlus, X, Search, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';
import { pageApi, jsonRequest } from '@/lib/ui/pageApi';
import { useAuth } from '@/components/AuthProvider';
import { toast } from 'sonner';
import { useDeleteConfirmation } from '@/components/ui/useDeleteConfirmation';
import { useFormValidation } from '@/hooks/useFormValidation';
import { validationSchemas } from '@/lib/validation';
import { FormField } from '@/components/FormField';

    interface Employee {
        id: string;
        first_name: string;
        last_name: string;
        email: string;
        role: string;
        assigned_store_id?: string;
    }

    interface Store {
        id: string;
        name: string;
    }

type SortKey = 'name' | 'email' | 'role';
type SortState = { key: SortKey; dir: 'asc' | 'desc' };

const controlClass = 'min-h-11 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white px-3 py-2 text-sm';

function SortableHeader({ label, sortKey, sort, onSort, sticky }: {
    label: string;
    sortKey: SortKey;
    sort: SortState;
    onSort: (key: SortKey) => void;
    sticky?: boolean;
}) {
    const active = sort.key === sortKey;
    const Icon = active ? (sort.dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
        <th
            scope="col"
            aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
            className={`px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider ${sticky ? 'sticky left-0 z-30 bg-gray-50 dark:bg-gray-900' : ''}`}
        >
            <button
                type="button"
                onClick={() => onSort(sortKey)}
                className={`inline-flex min-h-11 items-center gap-2 ${active ? 'text-gray-900 dark:text-white' : ''}`}
            >
                {label}
                <Icon size={14} aria-hidden="true" />
            </button>
        </th>
    );
}

    export default function EmployeesPage() {
        const { profile } = useAuth();
    const { askToDelete, deleteDialog } = useDeleteConfirmation('¿Eliminar empleado? Perderá acceso inmediato.');
        const [employees, setEmployees] = useState<Employee[]>([]);
        const [stores, setStores] = useState<Store[]>([]);
        const [loading, setLoading] = useState(true);
        const [isModalOpen, setIsModalOpen] = useState(false);
        const [editingEmployeeId, setEditingEmployeeId] = useState<string | null>(null);
        const employeeForm = useFormValidation(editingEmployeeId ? validationSchemas.employeeUpdate : validationSchemas.employee, { first_name: '', last_name: '', email: '', password: '', assigned_store_id: '' });
        const { values: newEmployee, change, errorFor, submit, isValid, submitting: createLoading } = employeeForm;

        const [query, setQuery] = useState('');
        const [sort, setSort] = useState<SortState>({ key: 'name', dir: 'asc' });

        const hasFilters = query.trim() !== '';
        const visibleEmployees = useMemo(() => {
            const term = query.trim().toLowerCase();
            const filtered = term
                ? employees.filter((emp) => [emp.first_name, emp.last_name, emp.email, emp.role]
                    .some((value) => (value ?? '').toLowerCase().includes(term)))
                : employees;
            const direction = sort.dir === 'asc' ? 1 : -1;
            return [...filtered].sort((a, b) => {
                if (sort.key === 'name') {
                    return `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`, 'es') * direction;
                }
                return (a[sort.key] ?? '').localeCompare(b[sort.key] ?? '', 'es') * direction;
            });
        }, [employees, query, sort]);

        const toggleSort = (key: SortKey) => setSort((current) => ({
            key,
            dir: current.key === key && current.dir === 'asc' ? 'desc' : 'asc',
        }));

        const fetchEmployees = useCallback(async () => {
            try {
                const { employees } = await pageApi<{ employees: Employee[] }>('/api/employees');
                setEmployees(employees);
            } catch {
                toast.error('No pudimos cargar los empleados.');
            } finally {
                setLoading(false);
            }
        }, []);

        useEffect(() => {
            if (!profile?.business_id) return;
            const controller = new AbortController();
            void fetchEmployees();
            void pageApi<{ stores: Store[] }>('/api/stores', { signal: controller.signal })
                .then(({ stores }) => setStores(stores))
                .catch(() => { if (!controller.signal.aborted) toast.error('No pudimos cargar las sucursales.'); });
            return () => controller.abort();
        }, [profile?.business_id, fetchEmployees]);

        const openEditModal = (emp: Employee) => {
            change('first_name', emp.first_name); change('last_name', emp.last_name); change('email', emp.email);
            change('password', ''); change('assigned_store_id', emp.assigned_store_id || '');
            setEditingEmployeeId(emp.id);
            setIsModalOpen(true);
        };

        const handleSaveEmployee = async (e: React.FormEvent) => {
            await submit(e, async (normalized) => {
            try {
                const url = editingEmployeeId ? `/api/employees/${editingEmployeeId}` : '/api/employees';
                await pageApi(url, jsonRequest(editingEmployeeId ? 'PATCH' : 'POST', normalized));
                toast.success(editingEmployeeId ? 'Empleado actualizado exitosamente' : 'Empleado creado exitosamente');

            await fetchEmployees();
            setIsModalOpen(false);
            change('first_name', ''); change('last_name', ''); change('email', ''); change('password', ''); change('assigned_store_id', '');
            setEditingEmployeeId(null);
        } catch (error: unknown) {
            toast.error(editingEmployeeId ? 'Error al actualizar: ' + (error instanceof Error ? error.message : 'Error desconocido') : 'Error al crear: ' + (error instanceof Error ? error.message : 'Error desconocido'));
        }
            });
        };

    return (
        <div className="space-y-6">
            {deleteDialog}
            <div className="flex justify-between items-center">
                <h1 className="text-3xl font-bold text-gray-800 dark:text-white">Empleados</h1>
                <button 
                    onClick={() => {
                        setEditingEmployeeId(null);
                        change('first_name', ''); change('last_name', ''); change('email', ''); change('password', ''); change('assigned_store_id', '');
                        setIsModalOpen(true);
                    }}
                    className="flex items-center space-x-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg transition-colors shadow-lg shadow-blue-600/20 active:scale-95"
                >
                    <UserPlus size={20} />
                    <span>Agregar Empleado</span>
                </button>
            </div>
            
            {loading ? (
                 <div className="text-center py-10">Cargando...</div>
            ) : employees.length === 0 ? (
                <div className="bg-white dark:bg-gray-800 rounded-xl p-12 text-center shadow-sm border border-gray-200 dark:border-gray-700">
                    <div className="bg-gray-100 dark:bg-gray-700 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 text-gray-400">
                        <Users size={32} />
                    </div>
                    <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">No tienes empleados registrados</h3>
                    <p className="text-gray-500 dark:text-gray-400 max-w-sm mx-auto">
                        Agrega empleados para que puedan gestionar tus sucursales y ver las alertas de pago.
                    </p>
                </div>
            ) : (
                <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
                    <div className="flex flex-wrap items-center gap-3 p-4 border-b border-gray-200 dark:border-gray-700">
                        <div className="relative min-w-40 flex-1">
                            <Search aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                            <input
                                type="search"
                                aria-label="Buscar empleados"
                                placeholder="Nombre, email o rol…"
                                value={query}
                                maxLength={200}
                                onChange={(event) => setQuery(event.target.value)}
                                className={`${controlClass} w-full pl-10 pr-4`}
                            />
                        </div>
                        {hasFilters && (
                            <button
                                type="button"
                                onClick={() => setQuery('')}
                                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-300 dark:border-gray-600 px-3 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
                            >
                                Limpiar filtros
                            </button>
                        )}
                        <span role="status" className="text-sm text-gray-500 tabular-nums">
                            {visibleEmployees.length} de {employees.length} empleados
                        </span>
                    </div>
                    <div className="max-h-[65vh] overflow-auto" role="region" aria-label="Tabla de empleados" tabIndex={0}>
                    <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                        <thead className="sticky top-0 z-20 bg-gray-50 dark:bg-gray-900">
                            <tr>
                                <SortableHeader label="Nombre" sortKey="name" sort={sort} onSort={toggleSort} sticky />
                                <SortableHeader label="Email" sortKey="email" sort={sort} onSort={toggleSort} />
                                <SortableHeader label="Rol" sortKey="role" sort={sort} onSort={toggleSort} />
                                <th scope="col" className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Acciones</th>
                            </tr>
                        </thead>
                        <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                            {visibleEmployees.map((emp) => (
                                <tr key={emp.id}>
                                    <td className="sticky left-0 z-10 bg-white dark:bg-gray-800 px-6 py-4 whitespace-nowrap">
                                        <div className="flex items-center">
                                            <div className="h-8 w-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-bold mr-3">
                                                {emp.first_name[0]}
                                            </div>
                                            <div className="text-sm font-medium text-gray-900 dark:text-white">
                                                {emp.first_name} {emp.last_name}
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                                        {emp.email}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap">
                                        <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-green-100 text-green-800">
                                            {emp.role}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium space-x-3">
                                        <button 
                                            className="text-blue-600 hover:text-blue-900 dark:hover:text-blue-400" 
                                            onClick={() => openEditModal(emp)}
                                        >
                                            Editar
                                        </button>
                                        <button 
                                            className="text-red-600 hover:text-red-900 dark:hover:text-red-400"
                                            onClick={() => askToDelete(async () => {
                                                try {
                                                    await pageApi(`/api/employees/${emp.id}`, { method: 'DELETE' });
                                                    void fetchEmployees();
                                                    toast.success('Empleado eliminado');
                                                } catch (err: unknown) {
                                                    toast.error('Error al eliminar: ' + (err instanceof Error ? err.message : 'Error desconocido'));
                                                }
                                            })}
                                        >
                                            Eliminar
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    </div>
                    {!visibleEmployees.length && (
                        <div className="p-8 text-center text-gray-500">
                            Sin resultados para esa búsqueda.{' '}
                            <button type="button" onClick={() => setQuery('')} className="underline">Limpiar filtros</button>
                        </div>
                    )}
                </div>
            )}

            {/* Create/Edit Employee Modal */}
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
                            {editingEmployeeId ? 'Editar Empleado' : 'Nuevo Empleado'}
                        </h2>
                        
                        <form onSubmit={handleSaveEmployee} className="space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <FormField label="Nombre" name="first_name" value={newEmployee.first_name} onChange={value => change('first_name', value)} onBlur={() => employeeForm.blur('first_name')} error={errorFor('first_name')} maxLength={100} required />
                                <FormField label="Apellido" name="last_name" value={newEmployee.last_name} onChange={value => change('last_name', value)} onBlur={() => employeeForm.blur('last_name')} error={errorFor('last_name')} maxLength={100} required />
                            </div>
                            <FormField label="Email" name="email" type="email" value={newEmployee.email} onChange={value => change('email', value)} onBlur={() => employeeForm.blur('email')} error={errorFor('email')} disabled={!!editingEmployeeId} required />
                            {!editingEmployeeId && <FormField label="Contraseña" name="password" type="password" value={newEmployee.password} onChange={value => change('password', value)} onBlur={() => employeeForm.blur('password')} error={errorFor('password')} autoComplete="new-password" required />}

                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Sucursal Asignada</label>
                                <select
                                    className="w-full px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 outline-none focus:ring-2 focus:ring-blue-500"
                                    value={newEmployee.assigned_store_id}
                                    onChange={e => change('assigned_store_id', e.target.value)}
                                >
                                    <option value="">-- Sin asignar --</option>
                                    {stores.map(store => (
                                        <option key={store.id} value={store.id}>{store.name}</option>
                                    ))}
                                </select>
                            </div>

                            <button 
                                type="submit"
                                disabled={!isValid || createLoading}
                                className="w-full mt-6 py-3 rounded-xl bg-blue-600 text-white font-bold hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center"
                            >
                                {createLoading ? <div className="animate-spin rounded-full h-5 w-5 border-2 border-white border-t-transparent" /> : (editingEmployeeId ? 'Guardar Cambios' : 'Crear Empleado')}
                            </button>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
