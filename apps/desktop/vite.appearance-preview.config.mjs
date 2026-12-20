// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: 'test-fixtures/appearance',
  plugins: [react()],
  css: { postcss: process.cwd() },
  publicDir: `${process.cwd()}/public`,
  server: { host: '127.0.0.1', port: 52392, strictPort: true, fs: { allow: ['../..'] } },
})
