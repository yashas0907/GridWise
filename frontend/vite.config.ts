/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    // One worker, files in sequence. Vitest otherwise starts a worker per CPU core, which
    // exhausts memory on small or memory-constrained machines (seen as "JavaScript heap out
    // of memory" at ~50 MB). The suite is small, so this costs only a few seconds.
    maxWorkers: 1,
    fileParallelism: false,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    restoreMocks: true,
  },
})
