import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  root: 'test-fixtures/bot-interview',
  plugins: [react()],
  css: { postcss: process.cwd() },
  publicDir: `${process.cwd()}/public`,
  server: {
    host: '127.0.0.1',
    port: 52493,
    strictPort: true,
    fs: { allow: ['../..'] },
  },
})
