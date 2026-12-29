'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { useRouter } from 'next/navigation';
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
    webSso: boolean;
    user: User | null;
    session: Session | null;
    profile: Profile | null;
    loading: boolean;
    signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
    webSso: false,
    user: null,
    session: null,
    profile: null,
    loading: true,
    signOut: async () => { },
});

export function AuthProvider({ children, webSso }: { children: React.ReactNode; webSso: boolean }) {
    const [user, setUser] = useState<User | null>(null);
    const [session, setSession] = useState<Session | null>(null);
    const [profile, setProfile] = useState<Profile | null>(null);
    const [loading, setLoading] = useState(true);
    const router = useRouter();

    useEffect(() => {
        if (webSso) {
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
        }

        let active = true;
        let unsubscribe: (() => void) | undefined;
        const legacyClient = import('@/lib/supabaseClient').then(({ supabase }) => supabase);
        let inFlightFor: string | null = null;
        const fetchProfile = async (userId: string, email?: string) => {
            // getSession() e INITIAL_SESSION disparan esto a la vez; una sola consulta por usuario.
            if (inFlightFor === userId) return;
            inFlightFor = userId;
            console.log('[Auth] Fetching profile for:', userId);
            const supabase = await legacyClient;
            try {
                const { data, error } = await supabase
                    .from('users')
                    .select('*')
                    .eq('id', userId)
                    .single();

                if (error) {
                    setProfile(null);
                    return;
                }
                setProfile({ ...data, email: email ?? '' });
            } catch (err: unknown) {
                console.error('[Auth] Catch error fetching profile:', err);
                
                // If it's a critical RLS or schema error (like recursion), force logout to break the loop
                if (err instanceof Error && (err.message.includes('infinite recursion') || err.message.includes('policy'))) {
                    console.error('[Auth] Critical DB error detected. Forcing logout.');
                    await supabase.auth.signOut();
                    router.push('/login');
                }
                
                setProfile(null);
            } finally {
                inFlightFor = null;
                setLoading(false);
            }
        };

        const initializeAuth = async () => {
            const supabase = await legacyClient;
            if (!active) return;
            const { data: { session: initialSession } } = await supabase.auth.getSession();
            if (!active) return;
            setSession(initialSession);
            setUser(initialSession?.user ?? null);
            
            if (initialSession?.user) {
                await fetchProfile(initialSession.user.id, initialSession.user.email);
            } else {
                setLoading(false);
            }
        };

        void legacyClient.then(supabase => {
            if (!active) return;
            const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
                setSession(session);
                setUser(session?.user ?? null);
                
                if (session?.user) {
                    // No esperar dentro del callback: supabase-js retiene un lock y la consulta se auto-bloquea.
                    setTimeout(() => { void fetchProfile(session.user.id, session.user.email); }, 0);
                } else {
                    setProfile(null);
                    setLoading(false);
                }
            });
            unsubscribe = () => subscription.unsubscribe();
            return initializeAuth();
        }).catch(error => {
            if (!active) return;
            console.error('[Auth] No se pudo cargar Supabase:', error);
            setLoading(false);
        });

        return () => {
            active = false;
            unsubscribe?.();
        };
    }, [router, webSso]);

    const signOut = async () => {
        if (webSso) {
            try {
                const response = await fetch('/api/auth/sso/logout', { method: 'POST', cache: 'no-store', redirect: 'error' });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                window.location.replace('/');
            } catch (error) {
                console.error('[Auth] No se pudo cerrar la sesión SSO:', error);
                toast.error('No pudimos cerrar la sesión. Volvé a intentar.');
            }
            return;
        }
        setProfile(null);
        const { supabase } = await import('@/lib/supabaseClient');
        await supabase.auth.signOut();
        router.push('/');
    };

    return (
        <AuthContext.Provider value={{ webSso, user, session, profile, loading, signOut }}>
            {children}
        </AuthContext.Provider>
    );
}

export const useAuth = () => useContext(AuthContext);
