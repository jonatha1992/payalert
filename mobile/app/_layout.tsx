import { Tabs, useRouter, useSegments } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { currentSession, onSessionChange } from '../src/auth';

import { paymentHintQueue } from '../src/notifications/client';

export default function RootLayout() {
  const router = useRouter();
  const segments = useSegments();
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let alive = true;
    const update = (session: Awaited<ReturnType<typeof currentSession>>) => {
      if (!alive) return;
      setSignedIn(Boolean(session));
      setReady(true);
    };
    const unsubscribe = onSessionChange(update);
    void currentSession().then(update, () => update(null));
    return () => { alive = false; unsubscribe(); };
  }, []);
  useEffect(() => {
    if (!ready) return;
    const authRoute = segments[0] === '(auth)';
    if (!signedIn && !authRoute) router.replace('/login');
    if (signedIn && authRoute) router.replace('/');
  }, [ready, signedIn, segments, router]);
  useEffect(() => {
    if (signedIn) void paymentHintQueue.flush().catch(() => Alert.alert('Avisos del celular', 'No pudimos enviar los avisos pendientes. Cerrá y volvé a abrir la app para reintentar.'));
  }, [signedIn]);
  if (!ready) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator /></View>;
  return <SafeAreaProvider><StatusBar style="auto" /><Tabs screenOptions={{ headerShown: true }}><Tabs.Screen name="(tabs)" options={{ href: null }} /><Tabs.Screen name="index" options={{ title: 'Inicio' }} /><Tabs.Screen name="notifications" options={{ title: 'Notificaciones' }} /><Tabs.Screen name="payment-hints" options={{ title: 'Avisos del celular' }} /><Tabs.Screen name="(auth)" options={{ href: null }} /></Tabs></SafeAreaProvider>;
}
