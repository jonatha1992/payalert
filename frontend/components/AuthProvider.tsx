'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { toast } from 'sonner';

interface Profile {
    id: string;
    role: 'admin' | 'owner' | 'employee';
    business_id: string;
    first_name: string;
    last_name: string;
    email?: string;
    assigned_store_id?: string;
}

type SessionProfile = Omit<Profile, 'business_id' | 'assigned_store_id' | 'email'> & {
    business_id: string | null;
    assigned_store_id: string | null;
};

interface AuthContextType {
    profile: Profile | null;
    loading: boolean;
    signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
    profile: null,
    loading: true,
    signOut: async () => { },
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [profile, setProfile] = useState<Profile | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const controller = new AbortController();
        const loadProfile = async () => {
            try {
                const response = await fetch('/api/session', { cache: 'no-store', signal: controller.signal });
                if (response.status === 401 || response.status === 403) return;
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const { profile: current }: { profile: SessionProfile } = await response.json();
                if (!controller.signal.aborted) {
                    setProfile({
                        ...current,
                        // El dashboard legado espera un string; admin puede no tener negocio.
                        business_id: current.business_id ?? '',
                        assigned_store_id: current.assigned_store_id ?? undefined,
                    });
                }
            } catch (error) {
                if (!controller.signal.aborted) console.error('[Auth] No se pudo cargar el perfil SSO:', error);
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        };
        void loadProfile();
        return () => controller.abort();
    }, []);

    const signOut = async () => {
        try {
            const response = await fetch('/api/auth/sso/logout', { method: 'POST', cache: 'no-store', redirect: 'error' });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            window.location.replace('/');
        } catch (error) {
            console.error('[Auth] No se pudo cerrar la sesión SSO:', error);
            toast.error('No pudimos cerrar la sesión. Volvé a intentar.');
        }

    };

    return (
        <AuthContext.Provider value={{ profile, loading, signOut }}>
        {children}
        </AuthContext.Provider>
    );
}

export const useAuth = () => useContext(AuthContext);
