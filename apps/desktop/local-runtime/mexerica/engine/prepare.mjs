// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Build step only. No package manager, lifecycle scripts or runtime downloads.
import { copyFile, mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { enginePackage } from '../../../electron/main/mexerica/engine/inventory.ts'

import { buildTools, checked, collectSources } from './archives.mjs'

export async function compile(root) {
  const worker = path.join(root, 'apps/desktop/local-runtime/mexerica/engine')
  const weights = 'packages/context-budget/src/weights.ts'
  const entry = path.join(worker, 'worker.mjs')

  await mkdir(worker, { recursive: true })
  await mkdir(path.dirname(path.join(root, weights)), { recursive: true })
  await copyFile(new URL(`../../../../../${weights}`, import.meta.url), path.join(root, weights))
  for (const file of [
    'anthropic-actions.mjs',
    'worker.mjs',
    'responses-context.mjs',
    'responses-events.mjs',
    'responses-images.mjs',
    'responses-usage.mjs',
  ])
    await copyFile(new URL(`./${file}`, import.meta.url), path.join(worker, file))
  const { build, RUNTIME_MODULE_ID } = buildTools('rolldown')
  const { output: outputs } = await build({
    input: entry,
    platform: 'node',
    external: /^node:/u,
    transform: { target: 'node24', define: { 'process.env.NODE_ENV': '"production"' } },
    write: false,
    output: { format: 'es', codeSplitting: false, minify: true },
  })
  const [chunk] = outputs

  if (
    outputs.length !== 1 ||
    !chunk.isEntry ||
    chunk.code.includes('modulepreload') ||
    !chunk.moduleIds.every(
      (id) => id === RUNTIME_MODULE_ID || path.normalize(id).startsWith(root + path.sep),
    ) ||
    !chunk.imports.every(isBuiltin) ||
    !chunk.dynamicImports.every((file) => file === chunk.fileName || isBuiltin(file))
  )
    throw new Error('Expected a standalone engine module')

  const notice =
    '// SDK query handling and Anthropic partial JSON parsing modified by Guilherme Vasques Ltda for Mexerica.'

  return Buffer.from(notice + '\n' + chunk.code)
}

export async function prepareEngine(directory) {
  const root = await mkdtemp(path.join(await realpath(os.tmpdir()), 'mexerica-engine-'))

  try {
    const notices = checked(await collectSources(root), enginePackage.noticesSha256)
    const bytes = checked(await compile(root), enginePackage.sha256)

    await mkdir(directory, { recursive: true })
    const temp = await mkdtemp(path.join(directory, 'prepare-'))

    try {
      for (const [file, contents] of [
        [enginePackage.notices, notices],
        [enginePackage.file, bytes],
      ]) {
        await writeFile(path.join(temp, file), contents, { mode: 0o400, flag: 'wx' })
        await rename(path.join(temp, file), path.join(directory, file))
      }
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
    console.log(
      `Verified ${Object.keys(enginePackage.sources).length} archives, ${bytes.length} bytes, SHA-256 ${enginePackage.sha256}`,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  await prepareEngine(
    fileURLToPath(new URL('../../../node_modules/.cache/mexerica-engine', import.meta.url)),
  )
