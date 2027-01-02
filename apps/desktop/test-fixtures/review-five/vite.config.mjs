import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { resolve } from 'node:path'

import { mexericaBrandAssets } from '../../scripts/copy-brand-assets.ts'

export default defineConfig({
  root: 'test-fixtures/review-five',
  base: './',
  plugins: [react(), mexericaBrandAssets()],
  css: { postcss: process.cwd() },
  publicDir: resolve('public'),
  server: { host: '127.0.0.1', port: 52549, strictPort: true, fs: { allow: ['../..'] } },
})
