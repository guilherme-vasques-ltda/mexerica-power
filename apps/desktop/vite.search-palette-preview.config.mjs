// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

import { mexericaBrandAssets } from './scripts/copy-brand-assets.ts'

export default defineConfig({
  root: 'test-fixtures/search-palette',
  plugins: [react(), mexericaBrandAssets()],
  css: { postcss: process.cwd() },
  publicDir: `${process.cwd()}/public`,
  server: { host: '127.0.0.1', port: 52396, strictPort: true, fs: { allow: ['../..'] } },
})
