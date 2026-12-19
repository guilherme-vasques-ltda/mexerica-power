// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: 'test-fixtures/connectors',
  plugins: [react()],
  publicDir: `${process.cwd()}/public`,
  server: { host: '127.0.0.1', port: 52389, strictPort: true, fs: { allow: ['../..'] } },
})
