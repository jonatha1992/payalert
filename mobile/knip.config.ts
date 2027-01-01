import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  // Expo Router discovers filename-based screens (including platform variants);
  // Vitest discovers its config and __tests__ specs.
  entry: ['modules/notification-listener/withNotificationListener.js'], // Local Android config plugin loaded by app.json.
  project: ['**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}'],
  ignoreDependencies: [
    '@expo/config-plugins', // The native app.json plugin uses the version provided by Expo.
    'expo-updates', // Knip assumes OTA updates unless explicitly disabled; no OTA package is installed.
    'expo-system-ui', // Inferred from Android userInterfaceStyle; native theme behavior is outside this cleanup.
  ],
};

export default config;
