import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { enginePackage, engineProvider } from '../../../electron/main/mexerica/engine/inventory.ts'

import { checked } from './archives.mjs'

// The CLI archives only the target runtime. Keep Desktop resources outside that directory.
export async function stageMacEngine(cache, target) {
  if (!enginePackage.packaged.includes(target)) throw new Error('Unsupported Mac engine target')
  const { prepareEngine } = await import('./prepare.mjs')

  await prepareEngine(path.join(cache, engineProvider, target))
}

// electron-builder may skip a missing extraResources folder. Check the actual .app before signing.
export function checkMacEngine(resources) {
  const dir = path.join(resources, engineProvider)

  if (!lstatSync(dir).isDirectory() || readdirSync(dir).length !== 2)
    throw new Error('Invalid Mac engine directory')
  for (const [file, hash] of [
    [enginePackage.file, enginePackage.sha256],
    [enginePackage.notices, enginePackage.noticesSha256],
  ]) {
    const target = path.join(dir, file)
    const stat = lstatSync(target)

    if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o333) !== 0)
      throw new Error('Expected a standalone read-only engine resource')
    checked(readFileSync(target), hash)
  }
}
