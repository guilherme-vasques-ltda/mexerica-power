// The Desktop's interface as a web page (web/): the same screens and the same channel tables,
// with web/ standing in for Electron, Node and the sign-in file.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig, searchForWorkspaceRoot } from 'vite'

import { mexericaBrandAssets } from './scripts/copy-brand-assets.ts'
import { mexericaReleaseNews } from './scripts/release-news.ts'
import { nodeStubs } from './web/node-stubs.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const web = path.join(here, 'web')
const swaps = new Map(
  [
    ['auth/config', 'auth-config.ts'],
    ['api-endpoint', 'api-endpoint.ts'],
    ['main/account-leave', 'account-leave.ts'],
    ['../../../brand/protected-paths', 'protected-paths.ts'],
  ].map(([from, to]) => [path.join(here, 'electron', from), path.join(web, to)]),
)

const swapModules = {
  name: 'web-swap-modules',
  enforce: 'pre',
  resolveId(id, importer) {
    if (id === 'electron') return path.join(web, 'electron.ts')
    if (!importer || !id.startsWith('.')) return null
    const target = path.resolve(path.dirname(importer.split('?')[0]), id).replace(/\.ts$/, '')

    return swaps.get(target) ?? null
  },
}

export default defineConfig({
  base: '/',
  define: { __E2E_DECISION_FILES__: 'false' },
  server: { fs: { allow: [searchForWorkspaceRoot(process.cwd()), '../../brand'] } },
  plugins: [swapModules, nodeStubs(web), react(), mexericaBrandAssets(), mexericaReleaseNews()],
  build: {
    outDir: 'dist-web',
    emptyOutDir: true,
    sourcemap: false,
    rolldownOptions: { input: 'web/index.html' },
  },
})
