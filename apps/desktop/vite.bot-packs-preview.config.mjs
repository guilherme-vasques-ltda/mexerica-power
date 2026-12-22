import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: 'test-fixtures/bot-packs',
  plugins: [react()],
  define: { 'import.meta.env.DEV': 'false' },
  css: { postcss: process.cwd() },
  publicDir: `${process.cwd()}/public`,
  server: { host: '127.0.0.1', port: 52431, strictPort: true, fs: { allow: ['../..'] } },
})
