import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: 'test-fixtures/about-preview',
  plugins: [react()],
  define: { 'import.meta.env.DEV': 'false' },
  css: { postcss: process.cwd() },
  publicDir: `${process.cwd()}/public`,
  server: { host: '127.0.0.1', port: 52411, strictPort: true, fs: { allow: ['../..'] } },
})
