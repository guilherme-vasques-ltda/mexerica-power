// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const avatarRoot = fileURLToPath(new URL('../../brand/assets/mexeriquinhas/', import.meta.url))

export default defineConfig({
  root: 'test-fixtures/projects',
  plugins: [
    react(),
    {
      name: 'projects-preview-local-avatars',
      configureServer(server) {
        server.middlewares.use((request, _response, next) => {
          const asset = request.url?.match(
            /^\/mexerica\/mexeriquinhas\/([\w-]+\/\d+\/[\w-]+\.webp)$/u,
          )?.[1]

          if (asset) request.url = `/@fs/${avatarRoot}${asset}`
          next()
        })
      },
    },
  ],
  css: { postcss: process.cwd() },
  publicDir: `${process.cwd()}/public`,
  server: {
    host: '127.0.0.1',
    port: 52389,
    strictPort: true,
    fs: { allow: ['../..', avatarRoot] },
  },
})
