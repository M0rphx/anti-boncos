import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import type { Plugin } from 'vite';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

/** Origin Supabase ikut connect-src hanya kalau env valid; selain itu CSP tetap 'self' saja. */
const supabaseOrigin = (url: string | undefined): string | null => {
  try {
    const u = new URL(url ?? '');
    return u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname)) ? u.origin : null;
  } catch {
    return null;
  }
};

const buildCsp = (cloudOrigin: string | null) =>
  [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    `connect-src 'self'${cloudOrigin ? ` ${cloudOrigin}` : ''}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');

/** CSP hanya di hasil build; dev server butuh inline script untuk HMR. Sumber tunggal: meta tag + file _headers. */
const cspPlugin = (csp: string): Plugin => ({
  name: 'inject-csp',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' }],
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: '_headers',
      source: `/*\n  Content-Security-Policy: ${csp}; frame-ancestors 'none'\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n`,
    });
  },
});

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    cspPlugin(buildCsp(supabaseOrigin(loadEnv(mode, '.', 'VITE_').VITE_SUPABASE_URL))),
    VitePWA({
      // "prompt" tanpa UI: versi baru aktif setelah semua tab ditutup, jadi input tidak pernah ke-reload paksa.
      registerType: 'prompt',
      // SW sendiri (src/sw.ts): precache + push + notificationclick.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      includeAssets: ['icons/icon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Anti-Boncos',
        short_name: 'Anti-Boncos',
        description: 'Catat pengeluaran dan tabungan per periode gajian.',
        lang: 'id',
        start_url: '/',
        display: 'standalone',
        background_color: '#f7f6f2',
        theme_color: '#f7f6f2',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,woff2}'],
        // Hanya subset latin yang dipakai UI bahasa Indonesia.
        globIgnores: ['**/*-{cyrillic,cyrillic-ext,greek,vietnamese}-*.woff2'],
      },
    }),
  ],
  build: { assetsInlineLimit: 0 }, // font data: URI akan ditolak CSP
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
}));
