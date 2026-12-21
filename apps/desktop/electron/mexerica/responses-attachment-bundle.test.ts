import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { build } from 'vite'
import { resolveViteConfig, withExternalBuiltins } from 'vite-plugin-electron'

import { electronMainBuild } from '../../vite.config.ts'

test('the Electron main bundle leaves PDF attachment loading to Node', async () => {
  const result = await build(
    withExternalBuiltins(
      resolveViteConfig({
        entry: fileURLToPath(new URL('./responses-attachment-files.ts', import.meta.url)),
        vite: {
          logLevel: 'silent',
          build: { ...electronMainBuild, minify: true, write: false },
        },
      }),
    ),
  )
  const bundle = Array.isArray(result) ? result[0] : result

  assert.ok(bundle && 'output' in bundle)
  const entry = bundle.output.find((item) => item.type === 'chunk' && item.isEntry)

  assert.ok(entry?.type === 'chunk')
  assert.ok(entry.imports.includes('pdf-lib'), 'pdf-lib must remain an external runtime import')
  execFileSync(process.execPath, ['--input-type=module', '--eval', entry.code], {
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
  })
})
