import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))
const desktop = fileURLToPath(new URL('../../../../', import.meta.url))
export default defineConfig({
  root,
  plugins: [react()],
  css: { postcss: desktop },
  server: { host: '127.0.0.1', port: 52389, strictPort: true, fs: { allow: [desktop] } },
})
