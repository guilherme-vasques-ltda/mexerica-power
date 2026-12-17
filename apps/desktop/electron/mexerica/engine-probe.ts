// How the app looks for the AI programs on this computer and reads their versions without being
// asked to run them: only from absolute folders no other user can write to, and with an
// environment that carries where to look and nothing else, so no token or key of the person's
// shell reaches a program before they chose it.

import { statSync } from 'node:fs'
import path from 'node:path'

import { locateAgentCli } from '../main/local-runtime/agent-cli-find.ts'
import { readCliVersion } from '../main/local-runtime/agent-cli.ts'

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
]

const ownerOk = (uid: number) => {
  const me = process.getuid?.()

  return uid === 0 || me === undefined || uid === me
}

/** A folder to look in: absolute, and on macOS and Linux one only its owner (you or the system) can write. */
export function trustedDir(dir: string, platform: NodeJS.Platform = process.platform): boolean {
  if (!dir || !(platform === 'win32' ? path.win32 : path.posix).isAbsolute(dir)) return false
  if (platform === 'win32') return true
  const stat = statSync(dir, { throwIfNoEntry: false })

  return Boolean(stat?.isDirectory() && (stat.mode & 0o002) === 0 && ownerOk(stat.uid))
}

/** A program to run: an absolute file no other user can change, in a folder no other user can write. */
export function trustedFile(file: string, platform: NodeJS.Platform = process.platform): boolean {
  if (!(platform === 'win32' ? path.win32 : path.posix).isAbsolute(file)) return false
  if (platform === 'win32') return true
  const stat = statSync(file, { throwIfNoEntry: false })

  return Boolean(
    stat?.isFile() &&
    (stat.mode & 0o022) === 0 &&
    ownerOk(stat.uid) &&
    trustedDir(path.dirname(file), platform),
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
  const file = await locateAgentCli(provider, probeEnv(env)).catch(() => null)

  return file && trustedFile(file) ? file : null
}

/** Its version, read with the minimal environment, without a shell and with a time limit. */
export async function probeVersion(
  provider: LocalAgentProvider,
  env: NodeJS.ProcessEnv,
): Promise<string | undefined> {
  const file = await probeProgram(provider, env)

  return file ? readCliVersion(provider, file, probeEnv(env)) : undefined
}
