import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@zerotohero/shared/platform': path.resolve(__dirname, '../shared/src/platform.ts'),
      '@zerotohero/shared': path.resolve(__dirname, '../shared/src/index.ts'),
      '@zerotohero/data': path.resolve(__dirname, '../data/src/index.ts'),
      '@capacitor/preferences': path.resolve(__dirname, 'src/emptyCapacitorStub.ts'),
      '@capacitor/filesystem': path.resolve(__dirname, 'src/emptyCapacitorStub.ts'),
      'node:fs': path.resolve(__dirname, 'src/nodeFsStub.ts'),
      'node:path': path.resolve(__dirname, 'src/nodeFsStub.ts'),
      'node:os': path.resolve(__dirname, 'src/nodeFsStub.ts'),
    },
  },
  // Relative assets support the native virtual host and standalone previews.
  base: './',
  build: {
    outDir: 'dist'
  },
  server: {
    port: 5173
  }
})
