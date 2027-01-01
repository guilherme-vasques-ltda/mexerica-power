import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { build } from 'vite'
import { resolveViteConfig, withExternalBuiltins } from 'vite-plugin-electron'

import { electronMainBuild } from '../../vite.config.ts'

test('the built app sets userData before a shared chunk reads it', async (t) => {
  const desktop = fileURLToPath(new URL('../../', import.meta.url))
  const directory = await mkdtemp(path.join(desktop, '.app-paths-bundle-'))

  t.after(() => rm(directory, { recursive: true, force: true }))
  const files = {
    // As in main.ts: app-paths first, then modules that a lazy import also uses.
    'entry.mjs':
      "import '../electron/main/app-paths.ts'\nimport { folder } from './store.mjs'\nconsole.log(folder)\nexport const lazy = () => import('./lazy.mjs')\n",
    'store.mjs': "import { app } from 'electron'\nexport const folder = app.getPath('userData')\n",
    'lazy.mjs': "export { folder } from './store.mjs'\n",
  }

  for (const [name, text] of Object.entries(files))
    await writeFile(path.join(directory, name), text)
  const result = await build(
    withExternalBuiltins(
      resolveViteConfig({
        entry: path.join(directory, 'entry.mjs'),
        vite: {
          logLevel: 'silent',
          build: { ...electronMainBuild, outDir: path.join(directory, 'dist') },
        },
      }),
    ),
  )
  const bundle = Array.isArray(result) ? result[0] : result

  assert.ok(bundle && 'output' in bundle)
  const chunks = bundle.output.filter((item) => item.type === 'chunk')
  const holding = (text: RegExp) => chunks.find((chunk) => text.test(chunk.code))
  const entry = chunks.find((chunk) => chunk.isEntry)
  const reads = holding(/getPath\(["'`]userData["'`]\)/)
  const sets = holding(/setPath\(["'`]userData["'`]/)

  assert.ok(entry && reads && sets)
  assert.notEqual(reads, entry, 'the reader must be in a shared chunk for this to prove anything')
  const order = entry.imports.filter((name) => [reads.fileName, sets.fileName].includes(name))

  assert.deepEqual(order, [sets.fileName, reads.fileName])
})
