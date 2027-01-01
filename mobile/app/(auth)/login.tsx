import { useState } from 'react';
import { Pressable, Button, Text, TextInput, View } from 'react-native';
import { ApiError } from '../../src/api/client';
import { signIn } from '../../src/auth';

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState('');
  const submit = async () => {
    setMessage('');
    setBusy(true);
    try {
      await signIn(email, password);
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : 'No pudimos conectar. Revisá tu conexión y volvé a intentar.');
    } finally { setBusy(false); }
  };
  return <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 16 }}>
    <Text style={{ fontSize: 28, fontWeight: '700' }}>PayAlert</Text>
    <Text>Ingresá con tu cuenta TecnoFusion.</Text>
    <Text>Correo electrónico</Text>
    <TextInput accessibilityLabel="Correo electrónico" autoCapitalize="none" autoComplete="email" keyboardType="email-address" placeholder="Correo electrónico" value={email} onChangeText={setEmail} style={{ borderWidth: 1, borderColor: '#aaa', borderRadius: 8, padding: 12 }} />
    <Text>Contraseña</Text>
    <View style={{ justifyContent: 'center' }}>
      <TextInput accessibilityLabel="Contraseña" secureTextEntry={!visible} autoComplete="password" value={password}
        onChangeText={setPassword} style={{ borderWidth: 1, borderColor: '#888', borderRadius: 8, padding: 12, paddingRight: 52 }} />
      <Pressable accessibilityRole="button" accessibilityLabel={visible ? 'Ocultar contraseña' : 'Ver contraseña'}
        onPress={() => setVisible(!visible)} style={{ position: 'absolute', right: 0, height: 46, width: 48, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 21, height: 21, borderWidth: 2, borderTopLeftRadius: 16, borderBottomRightRadius: 16,
          transform: [{ rotate: '45deg' }], justifyContent: 'center', alignItems: 'center' }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#222' }} />
          {visible && <View style={{ position: 'absolute', height: 30, width: 2, backgroundColor: '#222' }} />}
        </View>
      </Pressable>
    </View>
    <Button title={busy ? 'Ingresando…' : 'Iniciar sesión'} disabled={busy || !email || !password} onPress={() => void submit()} />
    {!!message && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: '#a12622' }}>{message}</Text>}
  </View>;
}
