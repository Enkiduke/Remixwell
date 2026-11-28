import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  optimizeDeps: { entries: ['index.html'] },
  worker: { format: 'es' },
  // A desktop app loads from disk, so one larger bundle is fine.
  build: { chunkSizeWarningLimit: 2000 },
  test: { include: ['src/**/*.test.ts'] },
})
