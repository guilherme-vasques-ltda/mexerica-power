// Mexerica: Pi's terminal is Bash, which Windows does not have. It uses the one the computer has;
// where there is none, this downloads the portable Git for Windows from its project's own release,
// at a fixed version and digest, the first time a command runs. It is GPL software of its own,
// downloaded to the person's folder and never shipped with Mexerica (see NOTICE).
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, open, rename, rm } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { promisify } from 'node:util'

import { DOWNLOADING } from './windows-bash-words.mjs'

const run = promisify(execFile)
const VERSION = '2.56.1.2'
const RELEASE = 'https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2'
const ARCHIVES = {
  x64: {
    name: `PortableGit-${VERSION}-64-bit.7z.exe`,
    sha256: '61c3b2828a05e801c8b0f70abfd6df3d8af8c25dfd117d96aadb28f6f326f391',
  },
  arm64: {
    name: `PortableGit-${VERSION}-arm64.7z.exe`,
    sha256: '6f417e0941afd7fb2db81ffea2984bb77b8df23e595cb183bc38fb3b6d43e30e',
  },
}
const DOWNLOAD_TIMEOUT_MS = 15 * 60_000
const EXTRACT_TIMEOUT_MS = 5 * 60_000

/** One copy for every agent and account of this Windows user, whatever home an agent is given. */
export const bashFolder = (home = userInfo().homedir) =>
  join(home, 'AppData', 'Local', 'Mexerica', 'git', VERSION)

const onPath = (name, env) =>
  (env.PATH ?? env.Path ?? '')
    .split(delimiter)
    .filter(Boolean)
    .map((dir) => join(dir, name))
    .find((file) => existsSync(file))

/** Whether Pi will find a Bash of the computer's own, where it looks (its utils/shell.js). */
async function hasBash(env) {
  for (const root of [env.ProgramFiles, env['ProgramFiles(x86)']])
    if (root && existsSync(join(root, 'Git', 'bin', 'bash.exe'))) return true
  const git = onPath('git.exe', env)
  const shell = git && (await run(git, ['var', 'GIT_SHELL_PATH'], { env }).catch(() => undefined))

  if (/[\\/]usr[\\/]bin[\\/]sh\.exe\s*$/iu.test(shell?.stdout ?? '')) return true
  const bash = onPath('bash.exe', env)
  // These two start Linux inside Windows, which sees neither its programs nor its environment.
  return Boolean(bash) && !/[\\/](?:system32|windowsapps)[\\/]/iu.test(bash)
}

async function download({ name, sha256 }, file, signal) {
  const response = await fetch(`${RELEASE}/${name}`, { signal })

  if (!response.ok || !response.body) throw new Error(`github.com answered ${response.status}`)
  const hash = createHash('sha256')
  const out = await open(file, 'w')

  try {
    for await (const chunk of response.body) {
      hash.update(chunk)
      await out.writeFile(chunk)
    }
  } finally {
    await out.close()
  }
  if (hash.digest('hex') !== sha256) throw new Error('the file is not the one that was published')
}

/** An antivirus can hold the files it is still reading, which stops a rename for a moment. */
async function settle(from, to) {
  for (let tries = 0; ; tries++)
    try {
      return await rename(from, to)
    } catch (error) {
      // Another conversation finished it first.
      if (existsSync(join(to, 'bin', 'bash.exe'))) return undefined
      if (tries === 20) throw error
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
}

async function install(folder, signal) {
  const archive = ARCHIVES[process.arch]

  if (!archive) throw new Error(`there is none for ${process.arch}`)
  const partial = `${folder}.${process.pid}`
  const file = `${partial}.exe`

  await mkdir(dirname(folder), { recursive: true })
  try {
    await download(archive, file, signal)
    // The archive unpacks itself: -y asks nothing, -gm2 opens no window.
    await run(file, ['-y', '-gm2', `-o"${partial}"`], {
      signal,
      timeout: EXTRACT_TIMEOUT_MS,
      windowsHide: true,
      windowsVerbatimArguments: true,
    })
    if (!existsSync(join(partial, 'bin', 'bash.exe'))) throw new Error('it did not unpack')
    await settle(partial, folder)
  } finally {
    await rm(file, { force: true, maxRetries: 5 }).catch(() => {})
    await rm(partial, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})
  }
}

const words = () => {
  const locale = Intl.DateTimeFormat().resolvedOptions().locale
  const [language] = locale.split('-')

  return DOWNLOADING[locale] ?? DOWNLOADING[language === 'zh' ? 'zh-CN' : language] ?? DOWNLOADING.en
}

let installing

/**
 * Makes sure Pi finds a Bash before it runs a command; `say` tells the person about a download.
 * Resolves with why the terminal cannot open, or nothing when it can.
 */
export async function windowsBash({
  say,
  signal,
  env = process.env,
  platform = process.platform,
  folder = platform === 'win32' ? bashFolder() : undefined,
}) {
  if (platform !== 'win32' || (await hasBash(env))) return undefined
  if (!existsSync(join(folder, 'bin', 'bash.exe'))) {
    say(words())
    const limit = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)

    installing ??= install(folder, signal ? AbortSignal.any([signal, limit]) : limit).finally(
      () => (installing = undefined),
    )
    try {
      await installing
    } catch (error) {
      const why = [error.message, error.cause?.code].filter(Boolean).join(', ')

      return `The terminal did not open, and the command did not run. This Windows computer has no Bash, and Mexerica could not download Git for Windows from github.com (${why}). Tell the person why, in their language: they can check the internet connection, or ask whoever manages the computer to allow the download or to install Git for Windows. Everything that needs no terminal still works.`
    }
  }
  // Last, so nothing the computer has is replaced: Pi asks the Git it finds for its Bash.
  env.PATH = [env.PATH, join(folder, 'cmd')].filter(Boolean).join(delimiter)

  return undefined
}
