import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: 'test-fixtures/removed-person',
  plugins: [react()],
  publicDir: `${process.cwd()}/public`,
  server: { host: '127.0.0.1', port: 52392, strictPort: true, fs: { allow: ['../..'] } },
})
