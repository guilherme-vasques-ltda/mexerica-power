import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'

import { mexericaPath, withinProtectedPath } from '../../../../../../brand/protected-paths.ts'
import { envValue, homeOf } from '../../local-runtime/agent-cli-apps.ts'

import { enginePackage, engineProvider } from './inventory.ts'

let reserved: string | undefined

/** Called by the host, never from a settings or tunnel request. */
export function reserveEngine(directory: string) {
  reserved = path.join(directory, enginePackage.file)

  return reserved
}

function separate(candidate: string, root: string) {
  if (withinProtectedPath(process.platform, candidate, root)) return false
  const destination = mexericaPath(candidate, 'Runtime')
  const directory = mexericaPath(root, 'Runtime')

  if (withinProtectedPath(process.platform, destination, directory)) return false
  const source = statSync(path.join(directory, enginePackage.file), {
    bigint: true,
    throwIfNoEntry: false,
  })
  const target = statSync(destination, { bigint: true, throwIfNoEntry: false })

  return !source || source.dev !== target?.dev || source.ino !== target.ino
}

function outside(file: string, root: string) {
  if (!separate(file, root)) return false
  const ext = path.extname(file).toLowerCase()

  if (ext === '.lnk') return false
  if (ext !== '.cmd' || !statSync(file, { throwIfNoEntry: false })) return true
  const shim = readFileSync(file, 'utf8')
  const refs = [...shim.matchAll(/%~?dp0%?\\(node_modules\\[^"]+)"/giu)]

  return (
    refs.length > 0 &&
    refs.every(
      ([, target]) =>
        target && separate(path.join(path.dirname(file), ...target.split('\\')), root),
    )
  )
}

/** Check the selected file again at use time, including npm launchers and directory junctions. */
export function requireExternal(provider: string, ...paths: string[]) {
  if (provider === engineProvider) throw new Error('This engine is included with the app.')
  if (!reserved) return
  const root = path.dirname(reserved)

  try {
    const check = provider === 'pi' || provider === 'opencode' ? outside : separate

    if (paths.every((file) => check(file, root))) return
  } catch {
    // Includes broken or circular links. Do not retry the same name elsewhere.
  }
  throw new Error('Could not verify the external runtime location.')
}

export function verifyNpmTarget(
  provider: string,
  npm: string,
  pkg: string,
  env: NodeJS.ProcessEnv,
) {
  const windows = process.platform === 'win32'
  const prefix = windows
    ? (envValue(env, 'npm_config_prefix') ??
      path.join(envValue(env, 'APPDATA') ?? homeOf(env), 'npm'))
    : path.join(homeOf(env), '.local')
  const bin = windows ? prefix : path.join(prefix, 'bin')

  requireExternal(
    provider,
    npm,
    path.join(bin, provider),
    path.join(bin, `${provider}.cmd`),
    path.join(prefix, windows ? '' : 'lib', 'node_modules', pkg),
  )
}
