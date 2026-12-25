import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import { mexericaBrandAssets } from './scripts/copy-brand-assets.ts'

export default defineConfig({
  root: 'test-fixtures/device-apps',
  plugins: [react(), mexericaBrandAssets()],
  publicDir: `${process.cwd()}/public`,
  server: { host: '127.0.0.1', port: 52467, strictPort: true, fs: { allow: ['../..'] } },
})
