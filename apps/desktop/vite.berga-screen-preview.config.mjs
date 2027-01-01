import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

import { mexericaBrandAssets } from './scripts/copy-brand-assets.ts'

export default defineConfig({
  root: 'test-fixtures/berga-screen',
  plugins: [
    react(),
    mexericaBrandAssets(),
  ],
  resolve: {
    alias: [
      {
        find: /^.*components\/agent\/AgentPanel$/,
        replacement: fileURLToPath(
          new URL('./test-fixtures/berga-screen/panel.tsx', import.meta.url),
        ),
      },
    ],
  },
  css: { postcss: process.cwd() },
  publicDir: `${process.cwd()}/public`,
  server: {
    host: '127.0.0.1',
    port: 52541,
    strictPort: true,
    fs: { allow: ['../..'] },
  },
})
