// Build step only. No package manager, lifecycle scripts or runtime downloads.
import { copyFile, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'vite'

import { enginePackage } from '../../../electron/main/mexerica/engine/inventory.ts'

import { checked, collectSources } from './archives.mjs'

async function compile(root) {
  const entry = path.join(root, 'worker.mjs')

  await copyFile(new URL('./worker.mjs', import.meta.url), entry)
  const result = await build({
    root,
    configFile: false,
    envFile: false,
    publicDir: false,
    logLevel: 'error',
    resolve: { conditions: ['node', 'import', 'production'], mainFields: ['module', 'main'] },
    build: {
      target: 'node24',
      write: false,
      minify: 'oxc',
      emptyOutDir: false,
      rolldownOptions: {
        input: entry,
        platform: 'node',
        output: { format: 'es', codeSplitting: false },
        external: /^node:/u,
      },
    },
  })
  const outputs = [result].flat().flatMap((bundle) => bundle.output)
  const [chunk] = outputs

  if (
    outputs.length !== 1 ||
    !chunk.isEntry ||
    !chunk.imports.every(isBuiltin) ||
    !chunk.dynamicImports.every((file) => file === chunk.fileName || isBuiltin(file))
  )
    throw new Error('Expected a standalone engine module')

  const notice =
    '// OpenAI and Anthropic SDK query handling modified by Guilherme Vasques Ltda for Mexerica.'

  return Buffer.from(notice + '\n' + chunk.code)
}

export async function prepareEngine(directory) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mexerica-engine-'))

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
