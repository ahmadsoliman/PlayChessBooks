// SPDX-License-Identifier: GPL-3.0-or-later
// Builds src/prerender.tsx for Node, for scripts/prerender.mjs (npm run build runs both).
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  build: {
    ssr: 'src/prerender.tsx',
    outDir: 'build/prerender',
    emptyOutDir: true,
    rollupOptions: { output: { format: 'es', entryFileNames: 'prerender.mjs' } },
  },
  ssr: { noExternal: ['@lichess-org/chessground'] },
})
