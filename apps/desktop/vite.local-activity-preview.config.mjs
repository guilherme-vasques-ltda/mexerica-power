import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: 'test-fixtures/local-activity',
  plugins: [react()],
  css: { postcss: process.cwd() },
  publicDir: `${process.cwd()}/public`,
  server: { host: '127.0.0.1', port: 52393, strictPort: true, fs: { allow: ['../..'] } },
})
