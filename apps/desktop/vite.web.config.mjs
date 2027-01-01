// The Desktop's interface as a web page (web/): the same screens and the same channel tables,
// with web/ standing in for Electron, Node and the sign-in file.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig, searchForWorkspaceRoot } from 'vite'

import { mexericaBrandAssets } from './scripts/copy-brand-assets.ts'
import { mexericaReleaseNews } from './scripts/release-news.ts'
import { webImages } from './web/images.mjs'
import { nodeStubs } from './web/node-stubs.mjs'
import { precompress } from './web/precompress.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const web = path.join(here, 'web')
const at = (file) => path.join(here, file)
/** Modules the page has its own version of. */
const swaps = new Map(
  [
    ['electron/auth/config', 'auth-config.ts'],
    ['electron/fileTransfer/fetch-stored', 'fetch-stored.ts'],
    ['electron/api-endpoint', 'api-endpoint.ts'],
    ['electron/main/account-leave', 'account-leave.ts'],
    ['electron/mexerica/app-channels', 'app-channels.ts'],
    ['electron/mexerica/offline-announced', 'offline-announced.ts'],
    ['electron/mexerica/offline-outbox-store', 'offline-outbox-store.ts'],
    ['../../brand/protected-paths', 'protected-paths.ts'],
    ['src/mexerica/skyberga/copy', 'skyberga-copy.ts'],
    ['src/mexerica/outside-images/where', 'outside-images.ts'],
  ].map(([from, to]) => [at(from), path.join(web, to)]),
)
/** The same, only for one importer: [importer, imported, stand-in]. */
const lazySwaps = [
  [
    'electron/mexerica/main-channels.ts',
    'electron/mexerica/bot-packages/channels',
    'bot-packages.ts',
  ],
].map(([importer, from, to]) => [at(importer), at(from), path.join(web, to)])

/** The retry of the late channel table fetches the built chunk under a fresh query. */
const channelsMoreUrl = {
  name: 'web-channels-more-url',
  apply: 'build',
  generateBundle(_options, bundle) {
    const chunks = Object.values(bundle).filter((item) => item.type === 'chunk')
    const more = chunks.find((item) => item.facadeModuleId?.endsWith('/web/channels-more.ts'))

    if (!more) throw new Error('web/channels-more.ts was not built on its own')

    const url = JSON.stringify(`/${more.fileName}`)

    for (const chunk of chunks) chunk.code = chunk.code.replaceAll('__WEB_CHANNELS_MORE_URL__', url)
  },
}

const swapModules = {
  name: 'web-swap-modules',
  enforce: 'pre',
  resolveId(id, importer) {
    if (id === 'electron') return path.join(web, 'electron.ts')
    if (!importer || !id.startsWith('.')) return null
    const from = importer.split('?')[0]
    const target = path.resolve(path.dirname(from), id).replace(/\.ts$/, '')
    const lazy = lazySwaps.find(([only, one]) => only === from && one === target)

    return lazy?.[2] ?? swaps.get(target) ?? null
  },
}

export default defineConfig({
  base: '/',
  define: { __E2E_DECISION_FILES__: 'false' },
  server: { fs: { allow: [searchForWorkspaceRoot(process.cwd()), '../../brand'] } },
  plugins: [
    swapModules,
    channelsMoreUrl,
    nodeStubs(web),
    webImages(),
    react(),
    mexericaBrandAssets(),
    mexericaReleaseNews(),
    precompress(),
  ],
  build: {
    // The old web app's service worker cached what it found under /assets/.
    assetsDir: 'app',
    outDir: 'dist-web',
    emptyOutDir: true,
    sourcemap: false,
    rolldownOptions: {
      input: 'web/index.html',
      // A channel table importing what the page has no stand-in for breaks the build.
      onLog(level, log, handler) {
        if (log.code === 'IMPORT_IS_UNDEFINED' || log.code === 'MISSING_EXPORT')
          throw new Error(log.message)
        handler(level, log)
      },
    },
  },
})
