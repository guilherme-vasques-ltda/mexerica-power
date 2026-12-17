import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import path from 'node:path'

import { macMutation } from './mac-workspace-mutation.ts'
import { mutationPackage } from './workspace-mutation-package.ts'
import { scopeParts, withWorkspaceScope } from './workspace-read-scope.ts'
import { nativePins } from './workspace-test-build.ts'

import type { FileHandle } from 'node:fs/promises'

type Snapshot = { text: string; mode: number }
type Change = { before: Snapshot | null; after: Snapshot | null }

const maxBytes = 32 * 1024
const stagePrefix = '.workspace-mutation-'
const pending = new Map<string, Promise<unknown>>()
const refused = () => new Error('WORKSPACE_MUTATION_REFUSED')

class UnknownOutcome extends Error {
  constructor() {
    super('WORKSPACE_MUTATION_OUTCOME_UNKNOWN')
  }
}

function snapshot(value: unknown): value is Snapshot | null {
  if (value === null) return true
  if (!value || typeof value !== 'object') return false
  const { text, mode } = value as Partial<Snapshot>

  return (
    typeof text === 'string' &&
    text.length <= maxBytes &&
    !text.includes('\0') &&
    !/[\uD800-\uDFFF]/u.test(text) &&
    Buffer.byteLength(text) <= maxBytes &&
    typeof mode === 'number' &&
    Number.isInteger(mode) &&
    mode >= 0 &&
    mode <= 0o777
  )
}

async function verifiedResource(
  directory: string,
  resource: { file: string; sha256: string },
  maxSize: bigint,
) {
  const file = path.join(directory, resource.file)
  const listed = await lstat(file, { bigint: true })

  if (!listed.isFile() || listed.nlink !== 1n || listed.size > maxSize || listed.mode & 0o7222n)
    throw refused()
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW)

  try {
    const entry = await handle.stat({ bigint: true })
    const matches = (stat: typeof entry) =>
      stat.isFile() &&
      stat.dev === listed.dev &&
      stat.ino === listed.ino &&
      stat.mode === listed.mode &&
      stat.nlink === 1n &&
      stat.size === listed.size &&
      stat.ctimeNs === listed.ctimeNs

    if (!matches(entry)) throw refused()
    const bytes = Buffer.alloc(Number(entry.size) + 1)
    let length = 0

    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length)

      if (!bytesRead) break
      length += bytesRead
    }
    const program = bytes.subarray(0, length)

    if (
      BigInt(length) !== entry.size ||
      !matches(await handle.stat({ bigint: true })) ||
      createHash('sha256').update(program).digest('hex') !== resource.sha256
    )
      throw refused()

    return { program, handle }
  } catch (error) {
    await handle.close()
    throw error
  }
}

async function runWorker(
  program: Buffer,
  fd: number,
  addonFd: number,
  request: { parent: string; name: string; change: Change | undefined },
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  const { name, change } = request
  const temporary = `${stagePrefix}${randomUUID()}`
  const child = spawn(
    process.execPath,
    [
      '--permission',
      '--jitless',
      '--allow-addons',
      '--allow-fs-read=/proc/self/fd/4',
      '--allow-fs-read=/proc/self/fd/5',
      `--allow-fs-read=/proc/self/fd/4/${name}`,
      `--allow-fs-read=/proc/self/fd/4/${temporary}`,
      ...(change
        ? [
            `--allow-fs-write=/proc/self/fd/4/${name}`,
            `--allow-fs-write=/proc/self/fd/4/${temporary}`,
          ]
        : []),
      '--input-type=module',
      '-',
      mutationPackage.native.sha256,
      name,
      temporary,
    ],
    {
      cwd: '/',
      env: {
        HOME: '/',
        PATH: '',
        LANG: 'C',
        TERM: 'dumb',
        ELECTRON_RUN_AS_NODE: '1',
      },
      shell: false,
      stdio: ['pipe', 'ignore', 'ignore', 'ipc', fd, addonFd],
    },
  )

  let dispatched = false
  let abort: (() => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    return await new Promise<Snapshot | null>((resolve, reject) => {
      const fail = () => reject(dispatched && change ? new UnknownOutcome() : refused())

      abort = () => {
        if (!dispatched || !change) reject(refused())
      }
      child.once('error', fail)
      child.once('exit', fail)
      timer = setTimeout(fail, 15_000)
      if (!child.stdin) return fail()
      child.stdin.once('error', fail)
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) return abort()
      child.on('message', (input: unknown) => {
        if (!input || typeof input !== 'object') return fail()
        const message = input as { ready?: boolean; ok?: boolean; value?: unknown }

        if (!dispatched && message.ready === true) {
          dispatched = true
          child.send({ parent: request.parent, change }, (error) => {
            if (error) fail()
          })

          return
        }
        if (dispatched && message.ok === false) return reject(refused())
        if (!dispatched || message.ok !== true || !snapshot(message.value)) return fail()
        if (change && message.value !== null) return fail()
        resolve(message.value)
      })
      child.stdin.end(program)
    })
  } finally {
    clearTimeout(timer)
    if (abort) signal.removeEventListener('abort', abort)
    child.kill('SIGKILL')
  }
}

async function transaction(
  directory: string,
  root: string,
  relative: string,
  change: Change | undefined,
  signal: AbortSignal,
): Promise<Snapshot | null> {
  signal.throwIfAborted()
  if (process.platform !== 'linux' || process.arch !== 'x64' || !path.isAbsolute(directory))
    throw refused()
  scopeParts(root, true)
  const parts = scopeParts(relative, false)
  const name = parts.pop()

  if (!name || name.startsWith(stagePrefix)) throw refused()
  const parent = path.join(root, ...parts)
  const key = path.join(parent, name)
  const run = (pending.get(key) ?? Promise.resolve()).then(async () => {
    signal.throwIfAborted()
    const { program, handle } = await verifiedResource(directory, mutationPackage, 16_384n)

    await handle.close()
    const { handle: addon } = await verifiedResource(directory, mutationPackage.native, 32_768n)
    let pinned: FileHandle | undefined

    try {
      await withWorkspaceScope(root, parts, async (node) => {
        if (!node.stat.isDirectory()) throw refused()
        pinned = await open(
          `/proc/self/fd/${String(node.handle.fd)}/.`,
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
        )
      })
      if (!pinned) throw refused()

      return await runWorker(program, pinned.fd, addon.fd, { parent, name, change }, signal)
    } finally {
      try {
        await pinned?.close()
      } finally {
        await addon.close()
      }
    }
  })

  const settled = run.then(
    () => null,
    () => null,
  )

  pending.set(key, settled)
  try {
    return await run
  } catch (error) {
    if (error instanceof UnknownOutcome) throw error
    signal.throwIfAborted()
    throw refused()
  } finally {
    if (pending.get(key) === settled) pending.delete(key)
  }
}

export function workspaceMutation(
  directory: string,
  root: string,
  relative: string,
  signal: AbortSignal,
): Promise<Snapshot | null> {
  if (process.platform === 'darwin' && nativePins)
    return macMutation(directory, nativePins['mac-mutate.node'], { root, relative }, signal)

  return transaction(directory, root, relative, undefined, signal)
}

export async function compareAndSwapWorkspace(
  directory: string,
  root: string,
  relative: string,
  before: Snapshot | null,
  after: Snapshot | null,
  signal: AbortSignal,
): Promise<void> {
  if (!snapshot(before) || !snapshot(after)) throw refused()
  if (process.platform === 'darwin' && nativePins) {
    await macMutation(
      directory,
      nativePins['mac-mutate.node'],
      { root, relative, change: { before, after } },
      signal,
    )

    return
  }
  await transaction(
    directory,
    root,
    relative,
    {
      before: before && { text: before.text, mode: before.mode },
      after: after && { text: after.text, mode: after.mode },
    },
    signal,
  )
}
