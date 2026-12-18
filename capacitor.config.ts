import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'org.constitutionlaw.app',
  appName: 'The Constitution & Law',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      '*.supabase.co',
      'ais-pre-23e5d63ichap2ss45ln7br-1010262055688.asia-east1.run.app',
      'ais-dev-23e5d63ichap2ss45ln7br-1010262055688.asia-east1.run.app',
    ],
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'disable',
    },
  },
};

export default config;
