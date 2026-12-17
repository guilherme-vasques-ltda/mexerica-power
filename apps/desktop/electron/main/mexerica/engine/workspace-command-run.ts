import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import fs from 'node:fs/promises'

import type { FileHandle } from 'node:fs/promises'
import type { Readable, Writable } from 'node:stream'

const procFds = '/proc/self/fd'
const linuxPathOnly = 0x200000
const directoryFlags = linuxPathOnly | constants.O_DIRECTORY | constants.O_NOFOLLOW
const streamLimit = 64 * 1024
const stopGraceMs = 500
// eslint-disable-next-line sonarjs/publicly-writable-directories -- /tmp is an invocation-private tmpfs before Bash starts.
const env = { PATH: '/usr/bin:/bin', HOME: '/tmp/home', LANG: 'C', TERM: 'dumb' }

const supervise = `
set -eu
umask 077
trap 'exit 125' USR1
printf R >&3
exec 3>&-
IFS= read -r -d '' command || exit 125
exec 6<&0
(
  IFS= read -r ignored <&6 || :
  kill -USR1 1
) 4>&- 5>&- &
exec 6<&-
/usr/bin/env -i PATH="$PATH" HOME="$HOME" LANG="$LANG" TERM="$TERM" \\
  /bin/bash --noprofile --norc -c "$command" </dev/null >&4 2>&5 4>&- 5>&- &
wait "$!"
`

const prepare = `
set -eu
umask 077
test "$$" = 1 && test "$EUID" != 0 && test /proc/self -ef /proc/1 || exit 125
test -d /tmp && test ! -L /tmp || exit 125
/usr/bin/mount -i -n -t tmpfs -o size=8m,nr_inodes=1024,mode=0700,nosuid,nodev tmpfs /tmp
/usr/bin/mkdir -- "$HOME"
if ! test . -ef "$PWD"; then
  /usr/bin/mkdir /tmp/project
  /usr/bin/mount -i -n --no-canonicalize --bind . /tmp/project
  test . -ef /tmp/project || exit 125
  cd /tmp/project
fi
exec /usr/bin/setpriv --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all \\
  /bin/bash --noprofile --norc -c "$1"
`

type Input = {
  root: string
  command: string
  timeoutMs: number
  signal: AbortSignal
  expected?: readonly string[]
}
type Result = { stdout: string; stderr: string; exitCode: number }
type Failure = 'REFUSED' | 'UNAVAILABLE' | 'CANCELLED' | 'TIMEOUT' | 'OUTPUT_LIMIT'

class WorkspaceCommandError extends Error {
  constructor(reason: Failure) {
    super(`WORKSPACE_COMMAND_${reason}`)
  }
}

async function pinRoot(root: string): Promise<FileHandle> {
  if (!root.startsWith('/') || Buffer.byteLength(root) > 4096 || /\p{Cc}/u.test(root)) {
    throw new WorkspaceCommandError('REFUSED')
  }
  const components = root.slice(1).split('/')

  if (components.some((component) => !component || component === '.' || component === '..')) {
    throw new WorkspaceCommandError('REFUSED')
  }
  if ((await fs.statfs(procFds).catch(() => null))?.type !== 0x9fa0) {
    throw new WorkspaceCommandError('UNAVAILABLE')
  }

  let selected = await fs.open('/', directoryFlags)

  try {
    for (const component of components) {
      const parent = selected

      selected = await fs.open(`${procFds}/${String(parent.fd)}/${component}`, directoryFlags)
      await parent.close()
    }
    if ((await fs.readlink(`${procFds}/${String(selected.fd)}`)) !== root) {
      throw new WorkspaceCommandError('REFUSED')
    }

    return selected
  } catch (error) {
    await selected.close()
    throw error
  }
}

function execute(root: FileHandle, command: string, timeoutMs: number, signal: AbortSignal) {
  return new Promise<Result>((resolve, reject) => {
    const child = spawn(
      '/usr/bin/unshare',
      [
        '--user',
        '--map-current-user',
        '--keep-caps',
        '--pid',
        '--fork',
        '--kill-child=SIGKILL',
        '--net',
        '--ipc',
        '--mount-proc',
        '--propagation',
        'private',
        '--',
        '/bin/bash',
        '--noprofile',
        '--norc',
        '-c',
        prepare,
        'workspace-command-prepare',
        supervise,
      ],
      {
        cwd: `${procFds}/${String(root.fd)}`,
        env,
        stdio: ['pipe', 'ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
      },
    )
    const io: readonly (Readable | Writable | null | undefined)[] = child.stdio
    const [readyPipe, output, errors] = io.slice(3)
    const control = child.stdin

    if (!control || !readyPipe || !output || !errors) throw new WorkspaceCommandError('UNAVAILABLE')
    let ready = false
    let failure: Failure | undefined
    let hardStop: NodeJS.Timeout | undefined
    let drain: NodeJS.Timeout | undefined
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []

    const stop = (reason: Failure) => {
      if (failure) return
      failure = reason
      control.end()
      hardStop = setTimeout(() => {
        if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
          child.kill('SIGKILL')
        }
      }, stopGraceMs)
    }
    const abort = () => stop('CANCELLED')
    const fail = () => stop('UNAVAILABLE')
    const timeout = setTimeout(() => stop('TIMEOUT'), timeoutMs)

    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()

    readyPipe.on('data', (chunk: Buffer) => {
      if (failure) return
      if (ready || chunk.length !== 1 || chunk[0] !== 82) return fail()
      ready = true
      control.write(`${command}\0`)
    })
    const capture = (chunks: Buffer[]) => {
      let length = 0

      return (chunk: Buffer) => {
        if (failure) return
        length += chunk.length
        if (length > streamLimit) return stop('OUTPUT_LIMIT')
        chunks.push(chunk)
      }
    }

    output.on('data', capture(stdout))
    errors.on('data', capture(stderr))
    for (const stream of [control, readyPipe, output, errors]) stream.on('error', fail)
    child.on('error', fail)
    child.once('exit', () => {
      drain = setTimeout(() => {
        fail()
        readyPipe.destroy()
        output.destroy()
        errors.destroy()
      }, stopGraceMs)
    })
    child.once('close', (code) => {
      clearTimeout(timeout)
      clearTimeout(hardStop)
      clearTimeout(drain)
      signal.removeEventListener('abort', abort)
      if (failure || !ready || code === null) {
        reject(new WorkspaceCommandError(failure ?? 'UNAVAILABLE'))
      } else {
        resolve({
          stdout: Buffer.concat(stdout).toString('utf8'),
          stderr: Buffer.concat(stderr).toString('utf8'),
          exitCode: code,
        })
      }
    })
  })
}

function validate(input: Input) {
  const { root, command, timeoutMs, signal } = input

  if (
    Object.keys(input).some(
      (key) => !['root', 'command', 'timeoutMs', 'signal', 'expected'].includes(key),
    ) ||
    (input.expected !== undefined &&
      (!Array.isArray(input.expected) ||
        input.expected.length !== 3 ||
        input.expected.some((part) => typeof part !== 'string'))) ||
    typeof root !== 'string' ||
    typeof command !== 'string' ||
    command.length > 1000 ||
    !command.trim() ||
    command.includes('\0') ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 120_000 ||
    !(signal instanceof AbortSignal)
  ) {
    throw new WorkspaceCommandError('REFUSED')
  }
}

function requireActive(signal: AbortSignal) {
  if (signal.aborted) throw new WorkspaceCommandError('CANCELLED')
}

/**
 * Linux x64 only: requires unprivileged user, PID, mount, network and IPC namespaces
 * and system util-linux. The PID namespace reaps every descendant, including a
 * separate session. `/tmp` (including HOME) is a private, bounded tmpfs that the
 * kernel discards; the workspace starts at the pinned directory even when beneath
 * the host `/tmp`. This is not filesystem or account confinement: an approved
 * command can still access other files and filesystem sockets of the local user.
 * The host must supply the selected root and the exact approved command.
 */
export async function runWorkspaceCommand(input: Input): Promise<Result> {
  const { root, command, timeoutMs, signal } = input

  if (process.platform !== 'linux' || process.arch !== 'x64' || !process.getuid?.()) {
    throw new WorkspaceCommandError('UNAVAILABLE')
  }
  validate(input)
  requireActive(signal)

  const deadline = performance.now() + timeoutMs
  const selected = await pinRoot(root).catch((error: unknown) => {
    if (error instanceof WorkspaceCommandError) throw error
    throw new WorkspaceCommandError('REFUSED')
  })

  try {
    requireActive(signal)
    if (input.expected) {
      const stat = await selected.stat({ bigint: true })
      const [directory, device, inode] = input.expected

      if (directory !== root || device !== String(stat.dev) || inode !== String(stat.ino))
        throw new WorkspaceCommandError('REFUSED')
    }
    const remaining = Math.ceil(deadline - performance.now())

    if (remaining < 1) throw new WorkspaceCommandError('TIMEOUT')

    return await execute(selected, command, remaining, signal)
  } catch (error) {
    if (error instanceof WorkspaceCommandError) throw error
    throw new WorkspaceCommandError('UNAVAILABLE')
  } finally {
    await selected.close().catch(() => {
      throw new WorkspaceCommandError('UNAVAILABLE')
    })
  }
}
