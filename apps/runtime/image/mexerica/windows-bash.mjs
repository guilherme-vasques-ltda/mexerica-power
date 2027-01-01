// Mexerica: Pi's terminal is Bash, which Windows does not have. It uses the one the computer has;
// where there is none, this downloads the portable Git for Windows from its project's own release,
// at a fixed version and digest, the first time a command runs. It is GPL software of its own,
// downloaded to the person's folder and never shipped with Mexerica (see NOTICE).
import { execFile, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { promisify } from 'node:util'

import { fetchProgram, programsFolder } from './fetched-program.mjs'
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
const EXTRACT_TIMEOUT_MS = 5 * 60_000

/** One copy for every agent and account of this Windows user, whatever home an agent is given. */
export const bashFolder = (home) => join(programsFolder('win32', home), 'git', VERSION)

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

async function unpack(archive, _folder, signal) {
  // -y asks nothing, -gm2 opens no window.
  await run(archive, ['-y', '-gm2'], { signal, timeout: EXTRACT_TIMEOUT_MS, windowsHide: true })

  // Where the archive unpacks itself: beside its own file, whatever address it is given.
  return join(dirname(archive), 'PortableGit')
}

async function install(folder, signal) {
  const archive = ARCHIVES[process.arch]

  if (!archive) throw new Error(`there is none for ${process.arch}`)
  await fetchProgram({
    folder,
    ready: join('bin', 'bash.exe'),
    files: [{ url: `${RELEASE}/${archive.name}`, sha256: archive.sha256, unpack }],
    signal,
  })
}

const words = () => {
  const locale = Intl.DateTimeFormat().resolvedOptions().locale
  const [language] = locale.split('-')

  return (
    DOWNLOADING[locale] ?? DOWNLOADING[language === 'zh' ? 'zh-CN' : language] ?? DOWNLOADING.en
  )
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
    installing ??= install(folder, signal).finally(() => (installing = undefined))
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

// Windows knows a program by the one that started it, and a program Git's Bash starts loses that
// link: ending the Bash, as Pi does on Stop, leaves it running. Bash itself keeps both in one group,
// which each command writes down before it begins, with its own number in Windows and its program.
// Then it reads the file it would have read without this, the app's runtime-guard.sh.
const NOTE_GROUP = `{ read -r group </proc/$$/pgid; read -r id </proc/$$/winpid; read -r program </proc/$$/winexename; } 2>/dev/null
[ "$group" = "$$" ] && printf '%s\\n' "$id" "$program" >"$MEXERICA_BASH_GROUPS/$group"
unset group id program BASH_ENV
if [ -n "$MEXERICA_BASH_ENV" ]; then
  export BASH_ENV="$MEXERICA_BASH_ENV"
  [ -r "$BASH_ENV" ] && . "$BASH_ENV"
fi
`
const LIST_GROUPS = `for entry in /proc/[0-9]*; do
  read -r group <"$entry/pgid" && read -r id <"$entry/winpid" || continue
  case " $MEXERICA_END " in *" $group "*) echo "$id" ;; esac
done 2>/dev/null
true`
const END_TIMEOUT_MS = 10_000

const running = (id) => {
  try {
    process.kill(id, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** Ends what the commands of these groups left running, and what that started in turn. */
function endGroups(groups) {
  if (groups.length === 0) return
  const { BASH_ENV: _note, ...env } = process.env
  const options = { encoding: 'utf8', timeout: END_TIMEOUT_MS, windowsHide: true }
  const { stdout } = spawnSync(groups[0].program, ['-c', LIST_GROUPS], {
    ...options,
    env: { ...env, MEXERICA_END: groups.map(({ name }) => name).join(' ') },
  })
  const left = (stdout ?? '').split(/\s+/u).filter(Boolean)
  if (left.length === 0) return
  const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe')
  spawnSync(taskkill, ['/F', '/T', ...left.flatMap((id) => ['/PID', id])], options)
}

let notes

/** Has every Bash this process starts from now on write its group down. */
export function noteBashGroups(platform = process.platform) {
  if (platform !== 'win32' || notes) return
  notes = mkdtempSync(join(tmpdir(), 'mexerica-bash-'))
  const script = join(notes, 'note.sh')
  writeFileSync(script, NOTE_GROUP)
  if (process.env.BASH_ENV) process.env.MEXERICA_BASH_ENV = process.env.BASH_ENV
  process.env.BASH_ENV = script.replaceAll('\\', '/')
  process.env.MEXERICA_BASH_GROUPS = notes.replaceAll('\\', '/')
  process.once('exit', () => rmSync(notes, { recursive: true, force: true }))
}

/**
 * Called on Stop (`all`), and when a command is over: one that ended by itself may leave something
 * running on purpose, one that ran out of time (`ended`) may not.
 */
export function endBashGroups({ all = false, ended = all } = {}) {
  if (!notes) return
  const over = readdirSync(notes)
    .filter((name) => /^\d+$/u.test(name))
    .map((name) => {
      const [id, program] = readFileSync(join(notes, name), 'utf8').split('\n')
      return { name, id: Number(id), program }
    })
    .filter(({ id, program }) => program && (all || !running(id)))
  for (const { name } of over) rmSync(join(notes, name), { force: true })
  if (ended) endGroups(over)
}
