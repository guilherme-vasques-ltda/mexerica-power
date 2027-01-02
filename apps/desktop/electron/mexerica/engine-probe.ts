// How the app looks for the AI programs on this computer and reads their versions without being
// asked to run them: only from absolute folders no other user can write to, and with an
// environment that carries where to look and nothing else, so no token or key of the person's
// shell reaches a program before they chose it.

import { execFile } from 'node:child_process'
import { readlinkSync, realpathSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { cmdLaunchOptions, cmdShell } from '../../../runtime/image/cmd-shell.mjs'
import { findAgentCli } from '../main/local-runtime/agent-cli-find.ts'
import { versionOf } from '../main/local-runtime/agent-cli-version.ts'
import { withVersionEnv } from '../main/mexerica/engine/probe.ts'

import { homebrewKeeps } from './engine-update-mode.ts'

import type { LocalAgentProvider } from '../main/local-runtime/providers.ts'

/** What a program needs to start and be found: where things are, the temp folder, the language. */
const KEEP = [
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'PATHEXT',
  'TMPDIR',
  'TEMP',
  'TMP',
  'LANG',
  'LC_ALL',
  'NVM_DIR',
  'NVM_BIN',
  'PNPM_HOME',
  'FNM_DIR',
  'NVM_HOME',
  'SCOOP',
  'MISE_DATA_DIR',
]

const ownerOk = (uid: number) => {
  const me = process.getuid?.()

  return uid === 0 || me === undefined || uid === me
}

const VERSION_TIMEOUT_MS = 15_000

const HOMEBREW = '/opt/homebrew'
/** The Mac group of the people who can already act as the system with their own password. */
const ADMIN = 80

function realPath(file: string): string | undefined {
  try {
    return realpathSync(file)
  } catch {
    return undefined
  }
}

/** Homebrew lets the Mac's administrators write in its own folder; anywhere else the group may not. */
export function onlyOwnerWrites(
  real: string,
  { mode, uid, gid }: { mode: number; uid: number; gid: number },
  platform: NodeJS.Platform = process.platform,
): boolean {
  const homebrew = platform === 'darwin' && gid === ADMIN && `${real}/`.startsWith(`${HOMEBREW}/`)

  return ownerOk(uid) && (mode & (homebrew ? 0o002 : 0o022)) === 0
}

/** The folders from Homebrew's own down to the one with the program. */
function homebrewParents(real: string): string[] {
  const parents: string[] = []

  if (real.startsWith(`${HOMEBREW}/`))
    for (let dir = path.dirname(real); dir.length >= HOMEBREW.length; dir = path.dirname(dir))
      parents.push(dir)

  return parents
}

/** The folders of every link on the way to the file: whoever writes in one can change where it leads. */
function linkFolders(file: string): string[] {
  const folders: string[] = []
  const walk = (name: string): string => {
    let at = '/'

    for (const part of name.split('/').filter(Boolean)) {
      const next = path.join(at, part)
      let link: string | undefined

      try {
        link = readlinkSync(next)
      } catch {
        // Not a link.
      }
      if (link === undefined) at = next
      else {
        folders.push(at)
        at = walk(path.resolve(at, link))
      }
    }

    return at
  }

  walk(path.resolve(file))

  return folders
}

/** A folder to look in: absolute, and on macOS and Linux one only its owner (you or the system) can write. */
export function trustedDir(dir: string, platform: NodeJS.Platform = process.platform): boolean {
  if (!dir || !(platform === 'win32' ? path.win32 : path.posix).isAbsolute(dir)) return false
  if (platform === 'win32') return true
  const real = realPath(dir)
  const stat = real && statSync(real, { throwIfNoEntry: false })

  return Boolean(stat && stat.isDirectory() && onlyOwnerWrites(real, stat, platform))
}

/** A program to run: an absolute file no other user can change, in a folder no other user can write,
 * both where it is found and where its link leads. */
export function trustedFile(file: string, platform: NodeJS.Platform = process.platform): boolean {
  if (!(platform === 'win32' ? path.win32 : path.posix).isAbsolute(file)) return false
  if (platform === 'win32') return true
  const real = realPath(file)
  const stat = real && statSync(real, { throwIfNoEntry: false })

  return Boolean(
    stat &&
    stat.isFile() &&
    onlyOwnerWrites(real, stat, platform) &&
    [path.dirname(file), ...linkFolders(file), ...homebrewParents(real), path.dirname(real)].every(
      (dir) => trustedDir(dir, platform),
    ),
  )
}

/** The environment a look runs with: the kept names and a PATH of trusted folders only. */
export function probeEnv(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  let pathValue = ''

  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue
    const name = platform === 'win32' ? key.toUpperCase() : key

    if (name === 'PATH') pathValue = value
    else if (KEEP.includes(name)) out[key] = value
  }
  const delimiter = platform === 'win32' ? ';' : ':'

  out[platform === 'win32' ? 'Path' : 'PATH'] = pathValue
    .split(delimiter)
    .filter((dir) => trustedDir(dir, platform))
    .join(delimiter)

  return out
}

/** The program a look would run for this provider, when it is found in a trusted place. */
export async function probeProgram(
  provider: LocalAgentProvider,
  env: NodeJS.ProcessEnv,
): Promise<string | null> {
  let file: string | null

  // Not the Microsoft Store lookup, which starts PowerShell with the app's whole environment.
  try {
    file = findAgentCli(provider, probeEnv(env))
  } catch {
    return null
  }

  return file && trustedFile(file) ? file : null
}

/** A program in Homebrew's folders on a Mac that the app leaves alone. Nothing is run to find out. */
export function homebrewOnly(
  provider: LocalAgentProvider,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
  find = findAgentCli,
  resolve?: (file: string) => string,
): boolean {
  if (platform !== 'darwin') return false
  try {
    const file = find(provider, env)

    return Boolean(
      file &&
      /^\/(?:opt\/homebrew|usr\/local)\//u.test(file) &&
      (homebrewKeeps(provider, file, resolve) || !trustedFile(file)),
    )
  } catch {
    return false
  }
}

/** Where a look runs: the person's home when it is trusted, else the system's temp folder. */
export function probeCwd(env: NodeJS.ProcessEnv): string {
  const home = env.HOME ?? env.USERPROFILE

  return home && trustedDir(home) ? home : os.tmpdir()
}

function runVersion(file: string, env: NodeJS.ProcessEnv, cwd: string): Promise<string> {
  const command = cmdShell(file, ['--version'])

  return new Promise((resolve, reject) => {
    execFile(
      command.file,
      command.args,
      { ...cmdLaunchOptions(command, env), cwd, timeout: VERSION_TIMEOUT_MS, windowsHide: true },
      (error, stdout, stderr) => {
        const output = `${stdout}${stderr}`

        if (error && !output.trim()) reject(new Error(error.message))
        else resolve(output)
      },
    )
  })
}

/** Its version, read with the minimal environment, from a trusted folder, without a shell and with a time limit. */
export async function probeVersion(
  provider: LocalAgentProvider,
  env: NodeJS.ProcessEnv,
): Promise<string | undefined> {
  const file = await probeProgram(provider, env)

  if (!file) return undefined
  const minimal = probeEnv(env)
  const cwd = probeCwd(minimal)
  const output = await withVersionEnv({ provider, env: minimal, cliPath: file }, (scoped) =>
    runVersion(file, scoped, cwd),
  )

  return versionOf(output)
}
