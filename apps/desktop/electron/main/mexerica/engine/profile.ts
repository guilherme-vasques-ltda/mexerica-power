import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { enginePackage, engineProvider } from './inventory.ts'

export type Identity = { owner: string; device: string; server: string }

const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

export function scopeOf(identity: Identity | null): string {
  if (!identity?.owner || !identity.device || !identity.server)
    throw new Error('Sign in on this computer to use this AI.')

  return digest(JSON.stringify([identity.server, identity.owner, identity.device]))
}

function directory(parent: string, name: string, create: boolean) {
  const dir = path.join(parent, name)

  if (create) {
    try {
      mkdirSync(dir, { mode: 0o700 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  if (!lstatSync(dir).isDirectory()) throw new Error('Invalid engine directory.')

  return dir
}

function singleFile(file: string) {
  const stat = lstatSync(file)

  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Invalid engine file.')

  return readFileSync(file)
}

export function verifiedProgram(file: string): Buffer {
  try {
    if (
      !lstatSync(path.dirname(file)).isDirectory() ||
      !(enginePackage.targets as readonly string[]).includes(`${process.platform}-${process.arch}`)
    )
      throw new Error('Invalid engine identity.')
    const bytes = singleFile(file)

    if (digest(bytes) === enginePackage.sha256) return bytes
  } catch {
    // All operations use the same unavailable state. There is no installer here.
  }
  throw new Error('The built-in engine is missing or could not be verified.')
}

function record(scope: string, instanceId: string) {
  return JSON.stringify({
    version: 1,
    provider: engineProvider,
    origin: 'embedded',
    scope,
    instanceId,
  })
}

/** Only the local host can allocate an identity. Never accept a caller's ID on creation. */
export function createProfile(root: string, scope: string) {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const profiles = directory(realpathSync(root), 'engine-profiles', true)
  const parent = directory(profiles, scope, true)
  const instanceId = `engine-${randomUUID()}`
  const folder = path.join(parent, instanceId)

  mkdirSync(folder, { mode: 0o700 })
  try {
    mkdirSync(path.join(folder, 'home'), { mode: 0o700 })
    writeFileSync(path.join(folder, 'origin.json'), record(scope, instanceId), {
      flag: 'wx',
      mode: 0o400,
    })
  } catch {
    rmSync(folder, { recursive: true, force: true })
    throw new Error('Could not set up the built-in engine.')
  }

  return instanceId
}

export function engineProfile(root: string, scope: string, instanceId: string) {
  try {
    if (!/^engine-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(instanceId))
      throw new Error('Invalid engine identity.')
    const profiles = directory(realpathSync(root), 'engine-profiles', false)
    const folder = directory(directory(profiles, scope, false), instanceId, false)

    if (singleFile(path.join(folder, 'origin.json')).toString() !== record(scope, instanceId))
      throw new Error('Invalid engine identity.')

    return {
      folder,
      home: directory(folder, 'home', false),
      account: `${engineProvider}.${scope}.${instanceId}`,
    }
  } catch {
    throw new Error('The built-in engine profile on this computer is unavailable.')
  }
}
