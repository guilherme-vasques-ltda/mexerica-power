import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import type { Readable } from 'node:stream'

type Input = {
  root: string
  command: string
  timeoutMs: number
  signal: AbortSignal
  expected?: readonly string[]
}
type Helper = { file: string; sha256: string }
type Result = { stdout: string; stderr: string; exitCode: number }
type Failure = 'REFUSED' | 'UNAVAILABLE' | 'CANCELLED' | 'TIMEOUT' | 'OUTPUT_LIMIT'

const streamLimit = 64 * 1024
const helperLimit = 2 * 1024 * 1024

class MacCommandError extends Error {
  constructor(reason: Failure) {
    super(`WORKSPACE_COMMAND_${reason}`)
  }
}

function isProjectPath(value: string) {
  return (
    /^[A-Za-z0-9_@.][A-Za-z0-9_@.+/-]*$/.test(value) &&
    value.split('/').every((part) => part && !['.', '..', '.git'].includes(part.toLowerCase()))
  )
}

function diffArgs(args: string[]) {
  const staged = args[0] === '--cached' || args[0] === '--staged'
  const files = staged ? args.slice(1) : args

  if (files.length && (files[0] !== '--' || !files.slice(1).every(isProjectPath))) {
    throw new MacCommandError('REFUSED')
  }

  return ['diff', '--no-ext-diff', '--no-textconv', ...(staged ? ['--cached'] : []), ...files]
}

export function macGitArgs(command: string): string[] {
  if (typeof command !== 'string' || command.length > 1000 || /[^\x20-\x7e\t]/.test(command)) {
    throw new MacCommandError('REFUSED')
  }
  const [binary, operation, ...args] = command.trim().split(/[ \t]+/)

  if (binary !== 'git') throw new MacCommandError('REFUSED')
  switch (operation) {
    case 'init':
      if (!args.length) return ['init', '--template=']
      break
    case 'add': {
      const files = args[0] === '--' ? args.slice(1) : args

      if (files.length && files.every(isProjectPath)) return ['add', '--', ...files]
      break
    }
    case 'diff':
      return diffArgs(args)
  }
  throw new MacCommandError('REFUSED')
}

async function identifyRoot(root: string, expected: Input['expected']) {
  if (
    !root.startsWith('/') ||
    Buffer.byteLength(root) > 1023 ||
    /\p{Cc}/u.test(root) ||
    root
      .slice(1)
      .split('/')
      .some((part) => !part || part === '.' || part === '..') ||
    (expected !== undefined &&
      (!Array.isArray(expected) ||
        expected.length !== 3 ||
        expected.some((part) => typeof part !== 'string')))
  ) {
    throw new MacCommandError('REFUSED')
  }
  const stat = await fs.lstat(root, { bigint: true })
  const device = String(stat.dev)
  const inode = String(stat.ino)

  if (
    !stat.isDirectory() ||
    (await fs.realpath(root)) !== root ||
    (expected && (expected[0] !== root || expected[1] !== device || expected[2] !== inode))
  )
    throw new MacCommandError('REFUSED')

  return [device, inode]
}

async function checkedBinary(helper: Helper) {
  if (
    typeof helper.file !== 'string' ||
    !path.isAbsolute(helper.file) ||
    !/^[a-f0-9]{64}$/.test(helper.sha256)
  )
    throw new MacCommandError('UNAVAILABLE')

  const file = await fs.open(
    helper.file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  )

  try {
    const stat = await file.stat()

    if (!stat.isFile() || stat.nlink !== 1 || stat.size < 32 || stat.size > helperLimit) {
      throw new MacCommandError('UNAVAILABLE')
    }
    const bytes = Buffer.alloc(stat.size + 1)
    let read = 0

    while (read < bytes.length) {
      const { bytesRead } = await file.read(bytes, read, bytes.length - read, read)

      if (!bytesRead) break
      read += bytesRead
    }
    const binary = bytes.subarray(0, read)

    if (
      read !== stat.size ||
      binary.readUInt32LE() !== 0xfeedfacf ||
      createHash('sha256').update(binary).digest('hex') !== helper.sha256
    )
      throw new MacCommandError('UNAVAILABLE')

    return binary
  } finally {
    await file.close()
  }
}

function execute(binary: string, args: string[], timeoutMs: number, signal: AbortSignal) {
  return new Promise<Result>((resolve, reject) => {
    const child = spawn(binary, args, {
      env: {},
      cwd: '/',
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
    })
    const [control, output, errors, readyPipe] = child.stdio

    if (!readyPipe) throw new MacCommandError('UNAVAILABLE')

    let failure: Failure | undefined
    let ready = false
    const stop = (reason: Failure) => {
      if (failure) return
      failure = reason
      control.end()
    }
    const abort = () => stop('CANCELLED')
    const fail = () => stop('UNAVAILABLE')
    const timer = setTimeout(() => stop('TIMEOUT'), timeoutMs)

    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()

    readyPipe.on('data', (chunk: Buffer) => {
      if (ready || chunk.length !== 1 || chunk[0] !== 82) return fail()
      ready = true
    })
    const capture = (stream: Readable) => {
      let size = 0
      const chunks: Buffer[] = []

      stream.on('data', (chunk: Buffer) => {
        if (failure) return
        size += chunk.length
        if (size > streamLimit) return stop('OUTPUT_LIMIT')
        chunks.push(chunk)
      })

      return chunks
    }
    const stdout = capture(output)
    const stderr = capture(errors)

    for (const stream of [control, output, errors, readyPipe]) stream.on('error', fail)
    child.on('error', fail)
    child.once('close', (code) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      if (failure) return reject(new MacCommandError(failure))
      if (code === 124) return reject(new MacCommandError('TIMEOUT'))
      if (code === 126) return reject(new MacCommandError('REFUSED'))
      if (!ready || code === null || code === 125 || code === 127) {
        return reject(new MacCommandError('UNAVAILABLE'))
      }
      resolve({
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
        exitCode: code,
      })
    })
  })
}

export async function runMacWorkspaceCommand(input: Input, helper: Helper): Promise<Result> {
  if (process.platform !== 'darwin' || !process.getuid?.()) throw new MacCommandError('UNAVAILABLE')
  const { root, command, timeoutMs, signal, expected } = input

  if (
    Object.keys(input).some(
      (key) => !['root', 'command', 'timeoutMs', 'signal', 'expected'].includes(key),
    ) ||
    typeof root !== 'string' ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 120_000 ||
    !(signal instanceof AbortSignal)
  )
    throw new MacCommandError('REFUSED')

  const args = macGitArgs(command)
  const deadline = performance.now() + timeoutMs

  function remaining() {
    if (signal.aborted) throw new MacCommandError('CANCELLED')
    const ms = Math.ceil(deadline - performance.now())

    if (ms < 1) throw new MacCommandError('TIMEOUT')

    return ms
  }
  remaining()
  const identity = await identifyRoot(root, expected).catch(() => {
    throw new MacCommandError('REFUSED')
  })
  let temp: string | undefined

  try {
    const bytes = await checkedBinary(helper)

    remaining()
    const tempParent = await fs.realpath(os.tmpdir())

    if (tempParent === root || tempParent.startsWith(`${root}/`))
      throw new MacCommandError('REFUSED')
    temp = await fs.mkdtemp(path.join(tempParent, 'mexerica-command-'))
    const binary = path.join(temp, 'supervisor')
    const home = path.join(temp, 'home')

    await fs.mkdir(home, { mode: 0o700 })
    await fs.writeFile(binary, bytes, { flag: 'wx', mode: 0o500 })
    const ms = remaining()

    return await execute(binary, [root, ...identity, home, String(ms), ...args], ms, signal)
  } catch (error) {
    if (error instanceof MacCommandError) throw error
    throw new MacCommandError('UNAVAILABLE')
  } finally {
    if (temp)
      await fs.rm(temp, { recursive: true, force: true }).catch(() => {
        throw new MacCommandError('UNAVAILABLE')
      })
  }
}
