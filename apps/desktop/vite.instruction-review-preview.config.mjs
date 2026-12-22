import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: 'test-fixtures/instruction-review',
  plugins: [react()],
  css: { postcss: process.cwd() },
  publicDir: `${process.cwd()}/public`,
  server: {
    host: '127.0.0.1',
    port: 52487,
    strictPort: true,
    fs: { allow: ['../..'] },
    proxy: { '/review': 'http://127.0.0.1:52488' },
  },
})
