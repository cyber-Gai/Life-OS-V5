import { existsSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { isSecretKey } from './build/guards';

// base './' so it works under GitHub Pages at /<repo-name>/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  if (mode === 'production') {
    // Fail the build instead of silently shipping an app that points at "undefined".
    const missing = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'].filter(k => !env[k] && !process.env[k]);
    if (missing.length) throw new Error(`Missing build env: ${missing.join(', ')} (see .env.example)`);
    if (isSecretKey(env.VITE_SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? ''))
      throw new Error('Refusing to build: that is a SECRET key (service_role / sb_secret_). Use the anon or publishable key.');
    for (const f of ['public/gai-192.png', 'public/gai-512.png','public/gai-mask.png','public/gai-apple.png','public/gai-favicon.png'])
      if (!existsSync(f)) throw new Error(`Missing ${f}`);
  }
  const buildId = `${(process.env.GITHUB_SHA ?? 'local').slice(0, 7)}-${process.env.BUILD_TIME ?? 'dev'}`;
  return {
    base: './',
    define: { __BUILD_ID__: JSON.stringify(buildId) },
    plugins: [react(), VitePWA({
      registerType: 'autoUpdate', includeAssets: ['gai-apple.png','gai-favicon.png'],
      manifest: { name: 'My Life OS V5', short_name: 'Life OS', start_url: './', scope: './', display: 'standalone',
        background_color: '#f6f6ef', theme_color: '#f6f6ef',
        icons: [{ src: 'gai-192.png', sizes: '192x192', type: 'image/png' }, { src: 'gai-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'gai-mask.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] },
      // App shell only. API responses (user data) are never put in the service-worker cache.
      workbox: { ...(env.VITE_PUSH_PUBLIC ? {importScripts:['./pilot-push.js']} : {}), globPatterns: ['**/*.{js,css,html,woff2,svg}'], navigateFallback: 'index.html', navigateFallbackDenylist: [/\/(?:mail|calendar)-return\.html(?:\?|$)/], runtimeCaching: [], cleanupOutdatedCaches: true },
    })],
  };
});
