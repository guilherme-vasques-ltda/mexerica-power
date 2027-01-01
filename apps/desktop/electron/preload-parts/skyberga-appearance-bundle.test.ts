import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

test('the sandboxed Skyberga preloads are self-contained when bundled together', async (t) => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const output = await mkdtemp(join(tmpdir(), 'skyberga-preload-'))

  t.after(() => rm(output, { recursive: true, force: true }))
  await build({
    root,
    configFile: false,
    publicDir: false,
    logLevel: 'silent',
    build: {
      outDir: output,
      rollupOptions: {
        input: {
          preload: join(root, 'electron/preload.ts'),
          'skyberga-corner-preload': join(root, 'electron/mexerica/skyberga/corner-preload.ts'),
        },
        external: ['electron', 'sherpa-onnx-node'],
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  })
  for (const name of ['preload', 'skyberga-corner-preload']) {
    const bundled = await readFile(join(output, `${name}.cjs`), 'utf8')

    assert.match(bundled, /mexericaSkybergaAppearance/u)
    assert.doesNotMatch(bundled, /require\(["']\.\//u, name)
  }
})
