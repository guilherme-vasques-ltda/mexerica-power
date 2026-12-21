import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { build, normalizePath } from 'vite'
import { resolveViteConfig, withExternalBuiltins } from 'vite-plugin-electron'

import { electronMainBuild } from '../../vite.config.ts'

test('the Electron main bundle loads PDF attachments from a split chunk', async (t) => {
  const desktop = fileURLToPath(new URL('../../', import.meta.url))
  const directory = await mkdtemp(path.join(desktop, '.attachment-bundle-'))

  t.after(() => rm(directory, { recursive: true, force: true }))
  const source = fileURLToPath(new URL('./responses-attachment-files.ts', import.meta.url))
  const entry = path.join(directory, 'entry.mjs')
  const outDir = path.join(directory, 'dist')

  await writeFile(
    entry,
    `export const loadAttachments = () => import(${JSON.stringify(normalizePath(path.relative(directory, source)))})\n`,
  )
  const result = await build(
    withExternalBuiltins(
      resolveViteConfig({
        entry,
        vite: {
          logLevel: 'silent',
          build: { ...electronMainBuild, minify: true, outDir },
        },
      }),
    ),
  )
  const bundle = Array.isArray(result) ? result[0] : result

  assert.ok(bundle && 'output' in bundle)
  const chunks = bundle.output.filter((item) => item.type === 'chunk')
  const attachment = chunks.find(
    (chunk) =>
      !chunk.isEntry &&
      Object.keys(chunk.modules).some((id) => normalizePath(id) === normalizePath(source)),
  )

  assert.ok(attachment, 'the PDF attachment module must be in a separate chunk')
  assert.ok(
    chunks.some((chunk) => chunk.imports.includes('pdf-lib')),
    'pdf-lib must remain an external runtime import',
  )
  const urls = chunks.map((chunk) => pathToFileURL(path.join(outDir, chunk.fileName)).href)

  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `await Promise.all(${JSON.stringify(urls)}.map((url) => import(url)))`,
    ],
    { cwd: desktop },
  )
})
