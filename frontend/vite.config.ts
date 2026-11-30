/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // In development the API is same-origin too: /api is proxied to the local backend.
  // GRIDWISE_API_PORT lets development point at a backend on another port when 8000 is taken.
  server: { port: 5173, strictPort: true, proxy: { '/api': `http://127.0.0.1:${process.env.GRIDWISE_API_PORT ?? 8000}` } },
  build: { chunkSizeWarningLimit: 1000 },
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
    // Pages draw the campus and the dispatch board as detailed SVG, which jsdom renders
    // slowly; whole-page tests that cross lazy routes need more than the 5 s default.
    testTimeout: 20_000,
  },
})
