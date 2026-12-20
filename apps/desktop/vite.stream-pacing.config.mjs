// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: 'test-fixtures/stream-pacing',
  plugins: [react()],
  css: { postcss: process.cwd() },
  publicDir: `${process.cwd()}/public`,
  build: {
    outDir: process.env.STREAM_PACING_OUT ?? 'node_modules/.stream-pacing',
    emptyOutDir: true,
  },
  server: { host: '127.0.0.1', port: 52391, strictPort: true, fs: { allow: ['../..'] } },
})
