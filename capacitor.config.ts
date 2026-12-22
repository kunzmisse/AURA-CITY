import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.nebulastudio.auracity',
  appName: 'AURA CITY',
  webDir: 'dist',
  server: {
    // The APK opens the existing production site. This keeps web, auth,
    // Supabase and multiplayer on the same live backend without copying secrets.
    url: 'https://aura-rp-jrnx.onrender.com',
    cleartext: false,
    allowNavigation: ['aura-rp-jrnx.onrender.com', 'aura-rp-realtime.onrender.com']
  }
};

export default config;
