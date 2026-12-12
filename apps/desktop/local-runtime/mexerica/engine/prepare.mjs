// Explicit development build. Never imported by the app or the scheduler.
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { enginePackage } from '../../../electron/main/mexerica/engine/inventory.ts'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const desktop = fileURLToPath(new URL('../../../', import.meta.url))
const staging = await mkdtemp(path.join(os.tmpdir(), 'mexerica-engine-'))

async function unpack(name, { version, sha256: expected }) {
  const file = `${path.basename(name)}-${version}.tgz`
  const response = await fetch(`https://registry.npmjs.org/${name}/-/${file}`, {
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
  })

  if (!response.ok) throw new Error(`Could not fetch ${name}`)
  const bytes = await response.arrayBuffer()

  if (sha256(Buffer.from(bytes)) !== expected) throw new Error(`Unexpected archive for ${name}`)
  const entries = await new Bun.Archive(bytes).files()

  for (const [entry, blob] of entries) {
    if (!entry.startsWith('package/') || !/\.(?:m?js|cjs|json)$/u.test(entry)) continue
    const components = entry.split('/').slice(1)

    if (components.some((part) => !part || part === '..' || /[\\:]/u.test(part)))
      throw new Error('Invalid archive path')
    const target = path.join(staging, 'node_modules', name, ...components)

    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, new Uint8Array(await blob.arrayBuffer()), { flag: 'wx' })
  }
}

// No package installation, lifecycle scripts, external modules or runtime downloads.
try {
  for (const [name, spec] of Object.entries(enginePackage.sources)) await unpack(name, spec)
  const entry = path.join(staging, 'worker.mjs')

  await writeFile(entry, await readFile(new URL('./worker.mjs', import.meta.url)))
  const build = await Bun.build({ entrypoints: [entry], target: 'node', minify: true })

  if (!build.success || build.outputs.length !== 1) throw new Error('Engine build failed')
  const bytes = Buffer.from(await build.outputs[0].arrayBuffer())
  const hash = sha256(bytes)

  if (hash !== enginePackage.sha256) throw new Error(`Unexpected engine digest: ${hash}`)
  const dir = path.join(desktop, 'node_modules', '.cache', 'mexerica-engine')
  const target = path.join(dir, enginePackage.file)

  await mkdir(dir, { recursive: true })
  const temp = await mkdtemp(path.join(dir, 'prepare-'))

  try {
    await writeFile(path.join(temp, 'output'), bytes, { mode: 0o400, flag: 'wx' })
    await rename(path.join(temp, 'output'), target)
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
  console.log(
    `Verified ${Object.keys(enginePackage.sources).length} archives, ${bytes.length} bytes, SHA-256 ${hash}`,
  )
} finally {
  await rm(staging, { recursive: true, force: true })
}
