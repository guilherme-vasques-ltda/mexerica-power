// Where Node version managers and other package managers put a CLI that a GUI app's PATH misses
// when the login shell could not be read (a slow or interactive rc file). Looked at after PATH
// and the installers' own folders, so the copy a terminal runs still comes first.

import { readdirSync } from 'node:fs'
import path from 'node:path'

import { envValue } from '../local-runtime/agent-cli-apps.ts'

const NUMBER = /^v?(\d+)\.(\d+)\.(\d+)$/u

/** The bin folder of each Node that nvm keeps, newest first. */
function nvmBins(root: string): string[] {
  let names: string[]

  try {
    names = readdirSync(path.join(root, 'versions', 'node'))
  } catch {
    return []
  }
  const parsed = names.flatMap((name) => {
    const match = NUMBER.exec(name)

    return match ? [{ name, parts: match.slice(1).map(Number) }] : []
  })

  parsed.sort(
    (a, b) => b.parts[0] - a.parts[0] || b.parts[1] - a.parts[1] || b.parts[2] - a.parts[2],
  )

  return parsed.map(({ name }) => path.join(root, 'versions', 'node', name, 'bin'))
}

/** Extra folders to look for an AI program in, after PATH and the installers' defaults. */
export function extraAgentCliDirs(
  home: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): string[] {
  if (platform === 'win32') {
    const localAppData = envValue(env, 'LOCALAPPDATA') ?? path.join(home, 'AppData', 'Local')

    return [
      ...(envValue(env, 'PNPM_HOME') ? [envValue(env, 'PNPM_HOME')!] : []),
      path.join(localAppData, 'pnpm'),
      path.join(home, '.bun', 'bin'),
      path.join(localAppData, 'Volta', 'bin'),
    ]
  }
  const nvm = envValue(env, 'NVM_DIR') ?? path.join(home, '.nvm')
  const pnpm =
    envValue(env, 'PNPM_HOME') ??
    (platform === 'darwin'
      ? path.join(home, 'Library', 'pnpm')
      : path.join(home, '.local', 'share', 'pnpm'))

  return [
    ...(envValue(env, 'NVM_BIN') ? [envValue(env, 'NVM_BIN')!] : []),
    path.join(home, '.bun', 'bin'),
    pnpm,
    path.join(home, '.volta', 'bin'),
    path.join(home, '.local', 'share', 'mise', 'shims'),
    path.join(home, '.asdf', 'shims'),
    path.join(home, '.npm-global', 'bin'),
    ...nvmBins(nvm),
  ]
}
