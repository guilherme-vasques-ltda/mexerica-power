// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'test-fixtures/bot-pins',
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: /^.*components\/sidebar\/sections-list$/,
        replacement: fileURLToPath(new URL('./rows-stub.tsx', import.meta.url)),
      },
    ],
  },
  server: { host: '127.0.0.1', port: 52398, strictPort: true, fs: { allow: ['../..'] } },
})
