import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

import { mexericaBrandAssets } from './scripts/copy-brand-assets.ts'

export default defineConfig({
  root: 'test-fixtures/motion',
  base: './',
  plugins: [mexericaBrandAssets(), react()],
  css: { postcss: process.cwd() },
  publicDir: `${process.cwd()}/public`,
  server: { host: '127.0.0.1', port: 52473, strictPort: true, fs: { allow: ['../..'] } },
})
