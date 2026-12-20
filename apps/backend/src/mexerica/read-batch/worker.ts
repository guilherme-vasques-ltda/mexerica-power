import { closeSync, read, write } from 'node:fs'
import { readdir, readFile, readlink } from 'node:fs/promises'
import { promisify } from 'node:util'

import { dlopen, FFIType, ptr } from 'bun:ffi'

import { readBatchLimits } from '@/config/mexerica-read-batch'

const FRAME = 4
const FAILED = 'Read batch worker unavailable'
const O_CLOEXEC = 0x80000
const readFd = promisify(read)
const writeFd = promisify(write)

function expectFrame(frame: Uint8Array, ...expected: number[]) {
  if (expected.some((byte, i) => byte !== frame[i])) throw new Error(FAILED)
}

async function frameFrom(fd: number) {
  const frame = new Uint8Array(FRAME)
  let used = 0

  while (used < FRAME) {
    const { bytesRead } = await readFd(fd, frame, used, FRAME - used, null)

    if (bytesRead === 0) throw new Error(FAILED)
    used += bytesRead
  }

  return frame
}

function start(binary: string) {
  const libc = dlopen('libc.so.6', {
    pipe2: { args: [FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
  })
  const fds = new Set<number>()
  const pipe = (): [number, number] => {
    const pair = new Int32Array(2)

    if (libc.symbols.pipe2(ptr(pair), O_CLOEXEC) !== 0) throw new Error(FAILED)
    const [first, second] = pair

    if (first === undefined || second === undefined) throw new Error(FAILED)
    const ends: [number, number] = [first, second]

    for (const fd of ends) fds.add(fd)

    return ends
  }

  try {
    const [stdin, input] = pipe()
    const [output, stdout] = pipe()
    const child = Bun.spawn([binary, String(process.pid)], {
      env: {},
      stdin,
      stdout,
      stderr: 'ignore',
    })

    fds.delete(input)
    fds.delete(output)

    return { child, input, output }
  } finally {
    for (const fd of fds) closeSync(fd)
    libc.close()
  }
}

function filterCount(status: string) {
  const count = /^Seccomp_filters:\s+(\d+)$/mu.exec(status)?.[1]

  return count === undefined ? undefined : Number(count)
}

async function confined(pid: number, signal: AbortSignal) {
  const parent = '/proc/self'
  const child = `/proc/${String(pid)}`
  const [status, parentStatus, limits, fds, input, output] = await Promise.all([
    readFile(`${child}/status`, { encoding: 'utf8', signal }),
    readFile(`${parent}/status`, { encoding: 'utf8', signal }),
    readFile(`${child}/limits`, { encoding: 'utf8', signal }),
    readdir(`${child}/fd`),
    readlink(`${child}/fd/0`),
    readlink(`${child}/fd/1`),
  ])
  const limit = String(readBatchLimits.addressSpace)

  return (
    process.platform === 'linux' &&
    /^NoNewPrivs:\s+1$/mu.test(status) &&
    /^Seccomp:\s+2$/mu.test(status) &&
    (filterCount(status) ?? -1) === (filterCount(parentStatus) ?? Infinity) + 1 &&
    new RegExp(`^Max address space[ \\t]+${limit}[ \\t]+${limit}[ \\t]+bytes[ \\t]*$`, 'mu').test(
      limits,
    ) &&
    /^Max cpu time[ \t]+1[ \t]+1[ \t]+seconds[ \t]*$/mu.test(limits) &&
    /^Max core file size[ \t]+0[ \t]+0[ \t]+bytes[ \t]*$/mu.test(limits) &&
    fds.length === 2 &&
    input.startsWith('pipe:[') &&
    output.startsWith('pipe:[') &&
    input !== output
  )
}

export async function withReadWorker<T>(
  binary: string,
  caller: AbortSignal,
  use: (
    worker: {
      input: (frame: number[]) => Promise<void>
      output: () => Promise<Uint8Array>
      eof: () => Promise<boolean>
      exited: Promise<number>
    },
    signal: AbortSignal,
  ) => Promise<T> | T,
) {
  if (process.platform !== 'linux') throw new Error(FAILED)
  const failed = new AbortController()
  const signal = AbortSignal.any([caller, failed.signal])

  signal.throwIfAborted()
  const { child, input, output } = start(binary)
  const kill = () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  }

  signal.addEventListener('abort', kill, { once: true })
  void child.exited.then(
    (code) => {
      if (code !== 0 || child.signalCode !== null) failed.abort()
    },
    () => {
      failed.abort()
    },
  )
  try {
    expectFrame(await frameFrom(output), 0, 0, 0, 0)
    signal.throwIfAborted()
    if (!(await confined(child.pid, signal))) throw new Error(FAILED)
    signal.throwIfAborted()

    return await use(
      {
        async input(frame) {
          signal.throwIfAborted()
          if (frame.length !== FRAME) throw new Error(FAILED)
          const { bytesWritten } = await writeFd(input, Uint8Array.from(frame), 0, FRAME, null)

          if (bytesWritten !== FRAME) throw new Error(FAILED)
        },
        output: () => frameFrom(output),
        eof: async () => (await readFd(output, new Uint8Array(1), 0, 1, null)).bytesRead === 0,
        exited: child.exited,
      },
      signal,
    )
  } finally {
    kill()
    signal.removeEventListener('abort', kill)
    try {
      await child.exited
    } finally {
      closeSync(input)
      closeSync(output)
    }
  }
}

export async function aggregateReadCounts(
  binary: string,
  calls: number,
  signal: AbortSignal,
  readCount: (ordinal: number, signal: AbortSignal) => Promise<number | undefined>,
) {
  if (!Number.isInteger(calls) || calls < 1 || calls > readBatchLimits.calls)
    throw new Error(FAILED)

  return withReadWorker(binary, signal, async (worker, active) => {
    await worker.input([calls, 1, 0, 0])
    for (let ordinal = 0; ordinal < calls; ordinal++) {
      expectFrame(await worker.output(), 1, ordinal, 0, 0)
      active.throwIfAborted()
      const count = await readCount(ordinal, active)

      if (count === undefined) throw new Error(FAILED)
      if (!Number.isInteger(count) || count < 0 || count > readBatchLimits.resourcesPerCall)
        throw new Error(FAILED)
      await worker.input([3, 1, count & 255, count >> 8])
    }
    const frame = await worker.output()

    expectFrame(frame, 2, 0)
    const total = (frame[2] ?? 0) | ((frame[3] ?? 0) << 8)

    if (total > calls * readBatchLimits.resourcesPerCall || !(await worker.eof()))
      throw new Error(FAILED)
    if ((await worker.exited) !== 0) throw new Error(FAILED)
    active.throwIfAborted()

    return total
  })
}
