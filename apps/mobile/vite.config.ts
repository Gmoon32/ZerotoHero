import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Relative assets are required for Capacitor file:// loading.
  base: './',
  publicDir: '../../packages/ui/public',
  resolve: {
    alias: {
      '@zerotohero/shared/platform': path.resolve(__dirname, '../../packages/shared/src/platform.ts'),
      '@zerotohero/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
      '@zerotohero/data': path.resolve(__dirname, 'src/browserData.ts')
      // NOTE: intentionally NO stub for @capacitor/* — mobile uses real Capacitor plugins
      // Desktop (packages/ui) aliases @capacitor/* to emptyCapacitorStub.ts; mobile must not.
    }
  },
  build: {
    outDir: 'dist'
  },
  server: {
    port: 5174
  }
})
