// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'test-fixtures/split-drop',
  plugins: [react()],
  css: { postcss: process.cwd() },
  resolve: {
    alias: [
      {
        find: /^.*mexerica\/shell\/TopBar$/,
        replacement: fileURLToPath(new URL('./top-bar-stub.tsx', import.meta.url)),
      },
    ],
  },
  server: { host: '127.0.0.1', port: 52504, strictPort: true, fs: { allow: ['../..'] } },
})
