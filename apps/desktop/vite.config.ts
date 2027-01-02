// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig, searchForWorkspaceRoot } from 'vite'
import electron from 'vite-plugin-electron/simple'

import { buildSidebarGestures } from './scripts/build-sidebar-gestures.ts'
import { mexericaBrandAssets } from './scripts/copy-brand-assets.ts'
import { mexericaReleaseNews } from './scripts/release-news.ts'

import type { InlineConfig, Plugin } from 'vite'

export const electronMainBuild = {
  outDir: 'dist-electron',
  rollupOptions: {
    external: [
      '@kubernetes/client-node',
      'node-pty',
      'sherpa-onnx-node',
      '@napi-rs/keyring',
      'electron-updater',
      'ws',
      'archiver',
      'electron-chrome-extensions',
      'electron-log',
      'electron-log/main',
      'pdf-lib',
      'undici',
      'tldts',
      'yaml',
    ],
    output: {
      // A chunk loads before the file that imports it. `main.ts` imports app-paths first, but a module
      // that moved to a shared chunk still read userData before app-paths had set it.
      codeSplitting: {
        groups: [{ name: 'app-paths', test: /electron[\\/]main[\\/]app-paths\.ts$/, priority: 1 }],
      },
    },
  },
} satisfies NonNullable<InlineConfig['build']>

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

export default defineConfig(({ command, mode }) => ({
  base: './',
  define: Object.fromEntries(
    ['__E2E_DECISION_FILES__', '__E2E_MODULES__'].map((name) => [
      name,
      JSON.stringify((command === 'serve' || mode === 'e2e') && process.env.NUPHOS_E2E === '1'),
    ]),
  ),
  // The app icon picker shows the images in brand/, outside this package.
  server: {
    fs: {
      allow: [searchForWorkspaceRoot(process.cwd()), '../../brand', '../runtime/image/mexerica'],
    },
  },
  // The XLSX worker loads this on demand; prebundle it before opening a preview
  // so dependency discovery does not reload the page and discard its dock source.
  optimizeDeps: { include: ['fflate'] },
  plugins: [
    react(),
    { name: 'sidebar-native-gestures', buildStart: buildSidebarGestures },
    mexericaBrandAssets(),
    mexericaReleaseNews(),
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
    {
      // The dev server injects an inline script that the page's packaged policy refuses.
      name: 'show-on-screen-dev-policy',
      apply: 'serve',
      transformIndexHtml: {
        order: 'pre',
        handler: (html, { path }) =>
          path.endsWith('/show-on-screen.html')
            ? html.replace(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/, '')
            : html,
      },
    },
    electron({
      main: {
        entry: 'electron/main.ts',
        // The plugin starts Electron with --no-sandbox, and Electron then runs no
        // preload in extension service workers, so their chrome.* APIs are missing.
        // Packaged builds are sandboxed; dev matches them outside Linux.
        onstart: ({ startup }) =>
          startup(process.platform === 'linux' ? ['.', '--no-sandbox'] : ['.']),
        vite: {
          // Where usage data goes is a build option; without both, none is asked for or sent.
          define: {
            'process.env.MEXERICA_LOCAL_DICTATION': JSON.stringify(
              process.env.MEXERICA_LOCAL_DICTATION ?? '',
            ),
            'process.env.POSTHOG_KEY': JSON.stringify(process.env.POSTHOG_KEY ?? ''),
            'process.env.POSTHOG_HOST': JSON.stringify(process.env.POSTHOG_HOST ?? ''),
          },
          build: {
            ...electronMainBuild,
            emptyOutDir: command === 'build',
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
          'skyberga-credential-preload': 'electron/mexerica/skyberga/credential-preload.ts',
          'skyberga-corner-preload': 'electron/mexerica/skyberga/corner-preload.ts',
          'show-on-screen-preload': 'electron/mexerica/show-on-screen-page-preload.ts',
          'skyberga-voice-media-preload': 'electron/mexerica/skyberga/voice-media/preload.ts',
          // Both workers also run outside the app archive.
          'bot-migration-worker': 'electron/mexerica/bot-migration/worker.ts',
          'checkpoints-worker': 'electron/mexerica/checkpoints/worker.ts',
          'local-dictation-worker': 'electron/mexerica/local-dictation/worker.ts',
        },
        vite: {
          build: {
            outDir: 'dist-electron',
            emptyOutDir: false,
            rollupOptions: {
              external: ['electron', 'sherpa-onnx-node'],
              output: {
                format: 'cjs',
                entryFileNames: '[name].cjs',
                // Rolldown can share a CommonJS helper between the two unpacked workers.
                chunkFileNames: 'worker-chunks/[name]-[hash].cjs',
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
      input: [
        'index.html',
        'local-runtime/skyberga-hud.html',
        'local-runtime/skyberga-corner.html',
        'local-runtime/show-on-screen.html',
      ],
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
