'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { pageApi, jsonRequest } from '@/lib/ui/pageApi';
import { Loader2 } from 'lucide-react';
import { useFormValidation } from '@/hooks/useFormValidation';
import { validationSchemas } from '@/lib/validation';
import { FormField } from '@/components/FormField';
import Link from 'next/link';
import { toast } from 'sonner';
import { friendlyErrorMessage } from '@/lib/ui/errorMessage';

export default function NewBusinessPage() {
    const businessForm = useFormValidation(validationSchemas.newBusiness, { name: '' });
    const { values, change, errorFor, submit, isValid, submitting } = businessForm;
    const [error, setError] = useState<string | null>(null);
    const router = useRouter();

    const handleSubmit = async (e: React.FormEvent) => {
        await submit(e, async (normalized) => {
        setError(null);

        try {
            await pageApi('/api/admin/businesses', jsonRequest('POST', normalized));

            toast.success('Negocio creado');
            router.push('/admin/businesses');
        } catch (err: unknown) {
            setError(friendlyErrorMessage(err, 'No se pudo crear el negocio. Revisá los datos e intentá de nuevo.'));
            toast.error(friendlyErrorMessage(err, 'No se pudo crear el negocio. Revisá los datos e intentá de nuevo.'));
        }
        });
    };

    return (
        <div className="max-w-2xl mx-auto">
            <h1 className="text-2xl font-bold mb-6 text-gray-800 dark:text-white">Nuevo Negocio</h1>

            <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm p-6 border border-gray-200 dark:border-gray-700">
                <form onSubmit={handleSubmit} className="space-y-6">
                    <FormField label="Nombre del Negocio" name="name" value={values.name} onChange={value => change('name', value)} onBlur={() => businessForm.blur('name')} error={errorFor('name')} maxLength={160} placeholder="Ej. Mi Tienda Genial" required />

                    {error && (
                        <div role="alert" className="text-red-600 text-sm bg-red-50 p-3 rounded-lg">{error}</div>
                    )}

                    <p className="text-sm text-gray-600 dark:text-gray-300">Las credenciales de Mercado Pago y Ualá se cargan después, desde Integraciones.</p>

                    <div className="flex justify-end space-x-3 pt-4 border-t border-gray-200 dark:border-gray-700">
                        <Link
                            href="/admin/businesses"
                            className="px-4 py-2 text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
                        >
                            Cancelar
                        </Link>
                        <button
                            type="submit"
                            disabled={!isValid || submitting}
                            className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-lg font-medium flex items-center space-x-2 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {submitting && <Loader2 className="animate-spin" size={18} />}
                            <span>{submitting ? 'Guardando…' : 'Crear Negocio'}</span>
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
