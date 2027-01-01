// Copyright Guilherme Vasques Ltda. See NOTICE.
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import { mexericaBrandAssets } from '../../scripts/copy-brand-assets.ts'

const root = fileURLToPath(new URL('.', import.meta.url))
const desktop = fileURLToPath(new URL('../../', import.meta.url))
const workspace = fileURLToPath(new URL('../../../../', import.meta.url))

export default defineConfig({
  root,
  plugins: [react(), mexericaBrandAssets()],
  css: { postcss: desktop },
  publicDir: fileURLToPath(new URL('../../public', import.meta.url)),
  server: {
    host: '127.0.0.1',
    port: 52477,
    strictPort: true,
    hmr: false,
    fs: { allow: [workspace] },
  },
})
