// Where fnm, mise, nvm-windows and Scoop put an AI program on Windows, which a GUI app's PATH
// often misses. Only folders inside the person's own profile are searched: one elsewhere, such as
// C:\nvm, can be writable by other people. Never mise's shims, which pick a version from the
// folder they run in, the project's included.

import { readdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { envValue, executable } from '../local-runtime/agent-cli-apps.ts'

function list(dir: string): string[] {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

/** The version folders under `dir`, such as `v22.11.0` or `2.1.3`, newest first. */
function versions(dir: string): string[] {
  return list(dir)
    .filter((name) => /^v?\d+\.\d+\.\d+$/u.test(name))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    .map((name) => path.join(dir, name))
}

function inside(dir: string, root: string): boolean {
  const relative = path.relative(root, dir)

  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

export function windowsManagedDirs(env: NodeJS.ProcessEnv): string[] {
  // Not HOME, which a Unix-like shell can point anywhere.
  const home = envValue(env, 'USERPROFILE') ?? os.homedir()
  const appData = envValue(env, 'APPDATA') ?? path.join(home, 'AppData', 'Roaming')
  const localAppData = envValue(env, 'LOCALAPPDATA') ?? path.join(home, 'AppData', 'Local')
  /** The folder a variable moved a manager to, when it is the person's own. */
  const moved = (name: string) => {
    const dir = envValue(env, name)
    const own = [home, appData, localAppData]

    return dir && path.isAbsolute(dir) && own.some((root) => inside(dir, root)) ? dir : undefined
  }

  const fnmDir = moved('FNM_DIR')
  const fnm = (fnmDir ? [fnmDir] : [path.join(appData, 'fnm'), path.join(home, '.fnm')]).flatMap(
    (root) => [
      path.join(root, 'aliases', 'default'),
      ...versions(path.join(root, 'node-versions')).map((dir) => path.join(dir, 'installation')),
    ],
  )
  const nvmHome = moved('NVM_HOME')
  const nvm = [
    ...(nvmHome ? [nvmHome] : []),
    path.join(localAppData, 'nvm'),
    path.join(appData, 'nvm'),
  ].flatMap(versions)
  const installs = path.join(moved('MISE_DATA_DIR') ?? path.join(localAppData, 'mise'), 'installs')
  // Node first, whose globals are what `npm install -g` leaves there.
  const mise = list(installs)
    .sort((a, b) => Number(b === 'node') - Number(a === 'node') || a.localeCompare(b))
    .flatMap((tool) => versions(path.join(installs, tool)))
    .flatMap((dir) => [dir, path.join(dir, 'bin'), path.join(dir, 'node_modules', '.bin')])
  const scoop = moved('SCOOP') ?? path.join(home, 'scoop')

  return [
    ...fnm,
    ...nvm,
    ...mise,
    path.join(scoop, 'shims'),
    ...['nodejs', 'nodejs-lts'].map((app) => path.join(scoop, 'apps', app, 'current', 'bin')),
  ]
}

/** Whether a program from those folders can run without looking for `node` elsewhere. A `.cmd`
 *  around a script, without its own node.exe, takes the first one found, in the project's folder
 *  before PATH. */
export function runsOnItsOwn(file: string, target: string): boolean {
  return (
    path.extname(target).toLowerCase() !== '.cmd' ||
    executable(path.join(path.dirname(file), 'node.exe'))
  )
}
