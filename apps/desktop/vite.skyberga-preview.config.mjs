import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const avatarRoot = fileURLToPath(new URL('../../brand/assets/mexeriquinhas/', import.meta.url))
const fontRoot = realpathSync(
  new URL('./node_modules/@fontsource-variable/nunito/files/', import.meta.url),
)

export default defineConfig({
  root: 'test-fixtures/skyberga',
  plugins: [
    react(),
    {
      name: 'skyberga-preview-local-avatars',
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
    port: 52393,
    strictPort: true,
    fs: { allow: ['../..', avatarRoot, fontRoot] },
  },
})
