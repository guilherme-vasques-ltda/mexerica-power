// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig, searchForWorkspaceRoot } from 'vite'
import electron from 'vite-plugin-electron/simple'

import { macPins } from './electron/main/mexerica/engine/mac-workspace-pins.ts'
import { screenPins } from './electron/main/mexerica/engine/screen-pins.ts'
import { buildSidebarGestures } from './scripts/build-sidebar-gestures.ts'
import { mexericaBrandAssets } from './scripts/copy-brand-assets.ts'

import type { Plugin } from 'vite'

/**
 * Nothing edits the source while the e2e suite runs, so a scenario's reload has nothing to
 * revalidate. Under Vite's `no-cache` every reload asked the dev server about ~2,100 modules
 * at once; on a loaded machine the tail of that burst came back ERR_INSUFFICIENT_RESOURCES,
 * the module graph never finished, and the window stayed blank for the rest of the run
 * (#4199). The document itself still comes from the server, so a reload is still a reload.
 */
const keepModulesCached: Plugin = {
  name: 'e2e-keep-modules-cached',
  apply: 'serve',
  configureServer: (server) => {
    if (!process.env.NUPHOS_E2E) return
    server.middlewares.use((request, response, next) => {
      // A navigation asks for text/html; a module script asks for */*.
      if (request.headers.accept?.includes('text/html')) return next()
      const setHeader = response.setHeader.bind(response)

      response.setHeader = (name: string, value: number | string | readonly string[]) =>
        setHeader(
          name,
          name.toLowerCase() === 'cache-control' ? 'public, max-age=31536000, immutable' : value,
        )
      next()
    })
  },
}

export default defineConfig(({ command }) => ({
  base: './',
  // The app icon picker shows the images in brand/, outside this package.
  server: { fs: { allow: [searchForWorkspaceRoot(process.cwd()), '../../brand'] } },
  // The XLSX worker loads this on demand; prebundle it before opening a preview
  // so dependency discovery does not reload the page and discard its dock source.
  optimizeDeps: { include: ['fflate'] },
  plugins: [
    react(),
    { name: 'sidebar-native-gestures', buildStart: buildSidebarGestures },
    mexericaBrandAssets(),
    {
      name: 'chrome-agent-extension',
      apply: 'build',
      buildStart: () => {
        execFileSync(
          process.execPath,
          [fileURLToPath(new URL('./scripts/build-chrome-extension.mjs', import.meta.url))],
          {
            stdio: 'inherit',
          },
        )
      },
    },
    keepModulesCached,
    electron({
      main: {
        entry: 'electron/main.ts',
        // The plugin starts Electron with --no-sandbox, and Electron then runs no
        // preload in extension service workers, so their chrome.* APIs are missing.
        // Packaged builds are sandboxed; dev matches them outside Linux.
        onstart: ({ startup }) =>
          startup(process.platform === 'linux' ? ['.', '--no-sandbox'] : ['.']),
        vite: {
          // The usage-analytics project key is a build option; without it none is sent.
          define: {
            __MEXERICA_SCREEN_PINS__: JSON.stringify(
              process.platform === 'darwin' &&
                process.env.MEXERICA_WORKSPACE_TEST_BUILD === '1' &&
                process.env.MEXERICA_SCREEN_TEST_BUILD === '1'
                ? screenPins(
                    JSON.parse(
                      readFileSync('build/local-runtime/.cache/mac-workspace/screen.json', 'utf8'),
                    ),
                  )
                : null,
            ),
            __MEXERICA_WORKSPACE_MAC_PINS__: JSON.stringify(
              process.platform === 'darwin' && process.env.MEXERICA_WORKSPACE_TEST_BUILD === '1'
                ? macPins(
                    JSON.parse(
                      readFileSync('build/local-runtime/.cache/mac-workspace/pins.json', 'utf8'),
                    ),
                  )
                : null,
            ),
            __MEXERICA_RESOURCES_TEST__: JSON.stringify(
              process.env.MEXERICA_RESOURCES_TEST_BUILD === '1',
            ),
            __MEXERICA_TERMINAL_TEST__: JSON.stringify(
              process.env.MEXERICA_TERMINAL_TEST_BUILD === '1',
            ),
            __MEXERICA_WORKSPACE_TEST__: JSON.stringify(
              process.env.MEXERICA_WORKSPACE_TEST_BUILD === '1',
            ),
            'process.env.POSTHOG_KEY': JSON.stringify(process.env.POSTHOG_KEY ?? ''),
          },
          build: {
            outDir: 'dist-electron',
            emptyOutDir: command === 'build',
            rollupOptions: {
              external: [
                '@kubernetes/client-node',
                'node-pty',
                '@napi-rs/keyring',
                'electron-updater',
                'ws',
                'posthog-node',
                'archiver',
                'electron-chrome-extensions',
                'electron-log',
                'electron-log/main',
                'undici',
                'tldts',
              ],
            },
          },
        },
      },
      preload: {
        // `browser-preload` runs in Dock browser pages (see webview-guard.ts); the Vault's one-time
        // code setup window has a preload of its own (electron/mexerica/vault-totp/setup-window.ts).
        input: {
          preload: 'electron/preload.ts',
          'browser-preload': 'electron/browser-preload.ts',
          'vault-totp-setup-preload': 'electron/mexerica/vault-totp/setup-preload.ts',
        },
        vite: {
          build: {
            outDir: 'dist-electron',
            emptyOutDir: false,
            rollupOptions: {
              output: {
                format: 'cjs',
                entryFileNames: '[name].cjs',
                // Several entries need it on; none imports another or anything dynamic, so no chunks.
                codeSplitting: true,
              },
            },
          },
        },
      },
    }),
  ],
  build: {
    outDir: 'dist',
    rolldownOptions: {
      input: ['index.html', 'local-runtime/skyberga-hud.html'],
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'lucide-initial',
              test: /node_modules[\\/]lucide-react/,
              tags: ['$initial'],
              priority: 20,
            },
            {
              name: 'vendor-initial',
              test: /node_modules/,
              tags: ['$initial'],
              minShareCount: 2,
              priority: 10,
            },
            {
              name: 'shared-initial',
              tags: ['$initial'],
              minShareCount: 2,
              priority: 5,
            },
          ],
        },
      },
    },
  },
}))
