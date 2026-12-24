// Throwaway proof (MEP-1923): builds the page that draws the bar, to be served by the proof itself.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  root: 'test-fixtures/skyberga',
  base: './',
  plugins: [react()],
  css: { postcss: process.cwd() },
  publicDir: false,
  build: {
    outDir: process.env.BARRA_OUT,
    emptyOutDir: true,
    target: 'esnext',
    rollupOptions: {
      input: fileURLToPath(new URL('./test-fixtures/skyberga/contagem.html', import.meta.url)),
    },
  },
})
