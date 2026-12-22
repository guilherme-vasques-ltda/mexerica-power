import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: 'test-fixtures/reserved-time',
  plugins: [react()],
  publicDir: `${process.cwd()}/public`,
  server: { host: '127.0.0.1', port: 52417, strictPort: true, fs: { allow: ['../..'] } },
})
