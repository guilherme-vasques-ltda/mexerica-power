import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import { digestOf, ENGINE_SOURCES } from '../../bundle-stamp.mjs'

if (!process.features.typescript)
  throw new Error('Mac engine packaging requires Node 22.18+ with TypeScript stripping enabled.')
const { enginePackage, engineProvider } =
  await import('../../../electron/main/mexerica/engine/inventory.ts')
const { checked } = await import('./archives.mjs')

// Only Desktop packaging needs the build toolchain. CLI and local runtime preparation can skip it.
export async function prepareMacApp(projectDir, arch) {
  const { Arch } = createRequire(import.meta.url)('electron-builder')

  await stageMacEngine(path.join(projectDir, 'build/local-runtime/.cache'), 'darwin-' + Arch[arch])
}

// The CLI archives only the target runtime. Keep Desktop resources outside that directory.
export async function stageMacEngine(cache, target) {
  if (!enginePackage.packaged.includes(target)) throw new Error('Unsupported Mac engine target')
  const stamp = digestOf(ENGINE_SOURCES)
  const marker = path.join(cache, engineProvider + '.stamp')

  // Both architectures run identical JS. Never trust a cache hit on the stamp alone.
  if (!existsSync(marker) || readFileSync(marker, 'utf8') !== stamp) {
    const { prepareEngine } = await import('./prepare.mjs')

    await prepareEngine(path.join(cache, engineProvider))
    checkMacEngine(cache)
    writeFileSync(marker, stamp)
  } else {
    checkMacEngine(cache)
    console.log(`Verified cached engine for ${target}, SHA-256 ${enginePackage.sha256}`)
  }
}

// electron-builder may skip a missing extraResources folder. Check the actual .app before signing.
export function checkMacEngine(resources) {
  const dir = path.join(resources, engineProvider)

  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() || readdirSync(dir).length !== 2)
    throw new Error(
      'Invalid Mac engine directory. Clear mexerica-engine and mexerica-engine.stamp in build/local-runtime/.cache, then prepare with --desktop-engine.',
    )
  for (const [file, hash] of [
    [enginePackage.file, enginePackage.sha256],
    [enginePackage.notices, enginePackage.noticesSha256],
  ]) {
    const target = path.join(dir, file)
    const stat = lstatSync(target, { throwIfNoEntry: false })

    if (!stat?.isFile() || stat.nlink !== 1 || (stat.mode & 0o333) !== 0)
      throw new Error('Expected a standalone read-only engine resource')
    checked(readFileSync(target), hash)
  }
}
