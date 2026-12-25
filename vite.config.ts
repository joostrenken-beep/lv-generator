import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Keine Verbindung zu fremden Servern: LVs und Preise verlassen das Gerät nicht.
const CSP = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self'", "img-src 'self' data: blob:",
  "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'", "font-src 'self'", "base-uri 'none'", "form-action 'none'",
].join('; ');

const csp = (): Plugin => ({
  name: 'csp', apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
});

export default defineConfig({
  base: '/lv-generator/',
  plugins: [
    react(), csp(),
    VitePWA({
      registerType: 'prompt', injectRegister: false,
      includeAssets: ['icon.svg', 'icon-180.png'],
      workbox: { globPatterns: ['**/*.{js,mjs,css,html,wasm,svg,png}'], maximumFileSizeToCacheInBytes: 8_000_000 },
      manifest: {
        name: 'LV-Generator Kanalbau', short_name: 'LV-Generator', lang: 'de', display: 'standalone',
        description: 'Leistungsverzeichnisse für Kanalbau und Kanalsanierung',
        background_color: '#eef2f1', theme_color: '#12414f',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  worker: { format: 'es' },
  build: { target: 'es2022' },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm', 'libxml2-wasm'] },
  test: { include: ['tests/unit/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
