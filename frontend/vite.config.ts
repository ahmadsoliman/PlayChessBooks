// SPDX-License-Identifier: GPL-3.0-or-later
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Installable app (PRD: PWA from the start, no offline requirement). The service worker
    // caches the app shell and the engine for speed; the API is never cached.
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'PlayChessBooks',
        short_name: 'ChessBooks',
        description: 'Turn chess book pages into interactive lessons.',
        theme_color: '#eceff5',
        background_color: '#eceff5',
        display: 'standalone',
        start_url: '/library',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,wasm}'],
        // The PDF viewer (pdf.js, its worker and decoders) loads only when a book is opened.
        // Stockfish (about 1.9 MB) is not precached either, so a first visit to the landing
        // page stays light; it is cached the first time a lesson starts the engine.
        globIgnores: ['pdfjs/**', 'assets/pdf*.js', 'assets/pdf*.mjs', 'engine/**'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/engine/'),
            handler: 'CacheFirst',
            options: { cacheName: 'engine', expiration: { maxEntries: 8 } },
          },
        ],
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  server: {
    host: true,
    proxy: {
      '/api': process.env.API_URL ?? 'http://localhost:8000',
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
