'use client';
import { useState } from 'react';
import { jsonRequest, pageApi } from '@/lib/ui/pageApi';
import Image from 'next/image';
import { Loader2, Mail, Lock } from 'lucide-react';
import { useFormValidation } from '@/hooks/useFormValidation';
import { validationSchemas } from '@/lib/validation';
import { FormField } from '@/components/FormField';
export default function LoginPage() {
    const loginForm = useFormValidation(validationSchemas.login, { email: '', password: '' });
    const { values, change, errorFor, submit, isValid, submitting } = loginForm;
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const handleLogin = async (e: React.FormEvent) => {
        await submit(e, async (normalized) => {
        setLoading(true);
        setError(null);
        try {
            const credentials = {
                email: normalized.email,
                password: normalized.password,
            };
                const response = await fetch('/api/auth/sso/login', {
                    ...jsonRequest('POST', credentials),
                    cache: 'no-store',
                    redirect: 'error',
                });
                if (!response.ok) {
                    const body = await response.json().catch(() => null);
                    setError(typeof body?.mensaje === 'string' ? body.mensaje : 'No pudimos iniciar sesión. Volvé a intentar.');
                    return;
                }
            const profile = await pageApi<{ role: string }>('/api/session')
                .catch(() => null);
            if (profile?.role === 'admin') {
                window.location.href = '/admin';
            } else {
                window.location.href = '/dashboard';
            }
        } catch {
            setError('No pudimos iniciar sesión. Revisá tus datos e intentá de nuevo.');
        } finally {
            setLoading(false);
        }
        });
    };
    return (
        <>
            <div className="min-h-screen bg-gray-100 dark:bg-gray-900 flex flex-col items-center justify-center p-4">
            <div className="max-w-md w-full bg-white dark:bg-gray-800 rounded-2xl shadow-xl overflow-hidden border border-gray-200 dark:border-gray-700">
                <div className="p-8">
                    <div className="flex flex-col items-center mb-8">
                        <Image src="/icon-512x512.png" alt="" width={56} height={56} className="h-14 w-14 rounded-2xl shadow-md mb-4" />
                        <h1 id="login-title" className="text-2xl font-bold text-center text-gray-900 dark:text-white">Ingresá a PayAlert</h1>
                        <details className="mt-3 text-left text-sm text-gray-600 dark:text-gray-300">
                            <summary className="min-h-11 cursor-pointer py-3 font-medium">¿Primera vez? Cómo se usa PayAlert</summary>
                            <ol className="list-decimal space-y-2 pl-5">
                                <li>Ingresá con la cuenta TecnoFusion que te asignaron para tu negocio.</li>
                                <li>Si atendés caja, abrí la terminal para generar un cobro y ver cuándo se confirma.</li>
                                <li>Si administrás un negocio, revisá los movimientos y reportes desde el menú.</li>
                            </ol>
                        </details>
                        <p className="mt-1 text-sm text-center text-gray-500 dark:text-gray-400">Controlá los cobros de tu negocio en tiempo real</p>
                    </div>
                    <form aria-labelledby="login-title" onSubmit={handleLogin} className="space-y-6">
                        <FormField label="Correo Electrónico" name="email" type="email" autoComplete="email" value={values.email} onChange={value => change('email', value)} onBlur={() => loginForm.blur('email')} error={errorFor('email')} placeholder="usuario@ejemplo.com" required icon={<Mail className="h-5 w-5" />} />
                        <FormField label="Contraseña" name="password" type="password" autoComplete="current-password" value={values.password} onChange={value => change('password', value)} onBlur={() => loginForm.blur('password')} error={errorFor('password')} placeholder="••••••••" required icon={<Lock className="h-5 w-5" />} />
                        {error && (
                            <div role="alert" className="bg-red-50 text-red-700 text-sm p-3 rounded-lg flex items-start">
                                <span className="font-medium mr-1">Error:</span> {error}
                            </div>
                        )}
                        <button
                            type="submit"
                            disabled={!isValid || submitting || loading}
                            className="w-full flex justify-center py-3 px-4 border border-transparent rounded-lg shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                            {loading ? (
                                <Loader2 className="animate-spin h-5 w-5" />
                            ) : (
                                'Ingresar'
                            )}
                        </button>
                    </form>
                </div>
                <div className="bg-gray-50 dark:bg-gray-700/50 px-8 py-4 border-t border-gray-100 dark:border-gray-700">
                    <p className="text-xs text-center text-gray-500 dark:text-gray-400">
                        ¿Necesitás acceso? Escribinos a tecnofusion.it@gmail.com
                    </p>
                </div>
            </div>
            <nav aria-label="Páginas legales" className="mt-5 flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs font-medium">
                <a href="/privacidad" className="text-gray-500 underline underline-offset-4 hover:text-gray-700 dark:text-gray-400 dark:hover:text-white">Privacidad</a>
                <a href="/terminos" className="text-gray-500 underline underline-offset-4 hover:text-gray-700 dark:text-gray-400 dark:hover:text-white">Términos del servicio</a>
            </nav>
            </div>
        </>
    );
}
