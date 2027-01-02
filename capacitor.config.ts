import type { CapacitorConfig } from '@capacitor/cli';

// The Android app is a native shell around the live site: it loads Primegram over HTTPS, so every web release
// reaches users instantly without a new APK. Only native changes (plugins, permissions) need a new install.
const config: CapacitorConfig = {
  appId: 'com.primegram.app',
  appName: 'Primegram',
  webDir: 'dist',
  // The Google Play copy marks itself so the site hides what Play does not allow (src/utils/playStore.ts).
  ...(process.env.PLAY_BUILD ? { android: { appendUserAgent: 'PrimegramPlay' } } : {}),
  server: {
    url: 'https://primegramx.co.ke',
    cleartext: false,
    androidScheme: 'https',
    allowNavigation: ['primegramx.co.ke', 'www.primegramx.co.ke', 'nrtvvddlnreqskzqksss.supabase.co', 'iyyenycwokksfqywmoio.supabase.co'],
  },
};

export default config;
