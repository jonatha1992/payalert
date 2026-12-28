'use client';

import { useEffect, useState } from 'react';
import { X, Store, Bell } from 'lucide-react';
import { pageApi, jsonRequest } from '@/lib/ui/pageApi';
import { useAuth } from '@/components/AuthProvider';
import { Spinner } from '@/components/ui/Spinner';
import { toast } from 'sonner';
import PushNotificationSettings from '@/components/PushNotificationSettings';
import audioManager from '@/lib/audioManager';
import { isToastEnabled, setToastEnabled } from '@/lib/notificationPreferences';

export default function DashboardSettingsPage() {
    const { profile } = useAuth();
    const [isEditBusinessOpen, setIsEditBusinessOpen] = useState(false);
    const [businessName, setBusinessName] = useState('');
    const [loading, setLoading] = useState(false);
    const [soundEnabled, setSoundEnabled] = useState(true);
    const [toastEnabled, setToastEnabledState] = useState(true);

    useEffect(() => {
        setSoundEnabled(audioManager.isAudioEnabled());
        setToastEnabledState(isToastEnabled());
    }, []);

    const handleOpenEditBusiness = async () => {
        if (!profile?.business_id) return;
        setIsEditBusinessOpen(true);
        try {
            const { business } = await pageApi<{ business: { name: string } }>('/api/business');
            setBusinessName(business.name);
        } catch {
            toast.error('No pudimos cargar el negocio.');
        }
    };

    const handleSaveBusiness = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        try {
            await pageApi('/api/business', jsonRequest('PATCH', { name: businessName }));
            setIsEditBusinessOpen(false);
            toast.success('Información actualizada correctamente');
        } catch {
            toast.error('Error al actualizar');
        } finally {
            setLoading(false);
        }
    };

    const toggleToast = () => {
        const next = !toastEnabled;
        setToastEnabledState(next);
        setToastEnabled(next);
        toast.info(`Alertas visuales ${next ? 'activadas' : 'desactivadas'}`);
    };

    const toggleSound = () => {
        const next = !soundEnabled;
        setSoundEnabled(next);
        audioManager.setEnabled(next);
        toast.info(`Sonido de notificación ${next ? 'activado' : 'desactivado'}`);
    };

    return (
        <div className="space-y-6">
            <h1 className="text-3xl font-bold text-gray-800 dark:text-white">Configuración</h1>
            
            <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 divide-y divide-gray-200 dark:divide-gray-700">
                <div className="p-6">
                    <div className="flex items-center space-x-3 mb-4">
                        <div className="bg-blue-100 dark:bg-blue-900/30 p-2 rounded-lg text-blue-600 dark:text-blue-400">
                            <Store size={20} />
                        </div>
                        <h2 className="text-lg font-medium text-gray-900 dark:text-white">Perfil de Negocio</h2>
                    </div>
                    <p className="text-gray-500 dark:text-gray-400 text-sm mb-4">Actualiza el nombre y la información visible de tu negocio.</p>
                    <button
                        type="button"
                        onClick={handleOpenEditBusiness}
                        className="text-blue-600 hover:text-blue-700 font-medium text-sm flex items-center hover:underline"
                    >
                        Editar información →
                    </button>
                </div>
                
                <div className="p-6">
                    <div className="flex items-center space-x-3 mb-4">
                        <div className="bg-purple-100 dark:bg-purple-900/30 p-2 rounded-lg text-purple-600 dark:text-purple-400">
                            <Bell size={20} />
                        </div>
                        <h2 className="text-lg font-medium text-gray-900 dark:text-white">Notificaciones</h2>
                    </div>
                    
                    <PushNotificationSettings />
                    
                    <div className="mt-6 space-y-2 max-w-md">
                        <div className="flex items-center justify-between gap-4 min-h-11">
                            <label htmlFor="toast-notifications-switch" className="text-sm font-medium text-gray-700 dark:text-gray-300 cursor-pointer">Alertas Visuales (Toast)</label>
                            <button
                                id="toast-notifications-switch"
                                type="button"
                                role="switch"
                                aria-checked={toastEnabled}
                                aria-label="Alertas Visuales (Toast)"
                                onClick={toggleToast}
                                className="inline-flex items-center justify-center min-w-12 min-h-11 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                            >
                                <span aria-hidden="true" className={`w-12 h-6 rounded-full transition-colors relative ${toastEnabled ? 'bg-blue-600' : 'bg-gray-200 dark:bg-gray-700'}`}>
                                    <span className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${toastEnabled ? 'translate-x-6' : ''}`} />
                                </span>
                            </button>
                        </div>
                        <div className="flex items-center justify-between gap-4 min-h-11">
                            <label htmlFor="sound-notifications-switch" className="text-sm font-medium text-gray-700 dark:text-gray-300 cursor-pointer">Sonido de Notificación</label>
                            <button
                                id="sound-notifications-switch"
                                type="button"
                                role="switch"
                                aria-checked={soundEnabled}
                                aria-label="Sonido de Notificación"
                                onClick={toggleSound}
                                className="inline-flex items-center justify-center min-w-12 min-h-11 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                            >
                                <span aria-hidden="true" className={`w-12 h-6 rounded-full transition-colors relative ${soundEnabled ? 'bg-blue-600' : 'bg-gray-200 dark:bg-gray-700'}`}>
                                    <span className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${soundEnabled ? 'translate-x-6' : ''}`} />
                                </span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Edit Business Modal */}
            {isEditBusinessOpen && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
                    <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-md p-6 relative shadow-xl">
                        <button
                            type="button"
                            aria-label="Cerrar modal"
                            onClick={() => setIsEditBusinessOpen(false)}
                            className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                        >
                            <X size={24} />
                        </button>
                        
                        <h2 className="text-2xl font-bold mb-6 text-gray-900 dark:text-white">Editar Negocio</h2>
                        
                        <form onSubmit={handleSaveBusiness} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Nombre del Negocio</label>
                                <input 
                                    required
                                    type="text" 
                                    className="w-full px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 outline-none focus:ring-2 focus:ring-blue-500"
                                    value={businessName}
                                    onChange={e => setBusinessName(e.target.value)}
                                />
                            </div>

                            <button 
                                type="submit"
                                disabled={loading}
                                className="w-full mt-6 py-3 rounded-xl bg-blue-600 text-white font-bold hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center"
                            >
                                {loading ? <Spinner size="sm" className="text-white" /> : 'Guardar Cambios'}
                            </button>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
