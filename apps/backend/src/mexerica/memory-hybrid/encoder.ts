// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One opt-in child per host process. Only the operator can select the installation.
// No inherited environment, query cache, command shell, or stderr forwarding. Node permissions
// do not block network access, so isolate the encoder's network at the operating system.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

import { validVector } from './rank.ts'

import type { ChildProcessWithoutNullStreams } from 'node:child_process'

export type Encoder = {
  encode(texts: string[], timeoutMs: number): Promise<number[][]>
  close(): void
}

type Request = {
  id: number
  count: number
  input: string
  timer: ReturnType<typeof setTimeout>
  resolve: (vectors: number[][]) => void
  reject: (err: Error) => void
}

const unavailable = () => new Error('Local memory encoder unavailable')

class WorkerClient implements Encoder {
  ready = false
  private next = 0
  private child: ChildProcessWithoutNullStreams
  private startup: ReturnType<typeof setTimeout>
  private pending: Request[] = []
  private buffer = ''
  private closed = false
  private onReady: () => void

  constructor(directory: string, onReady: () => void, onClosed: () => void) {
    const node = readFileSync(join(directory, 'node-path.txt'), 'utf8').trim()

    if (!isAbsolute(node)) throw unavailable()
    // The native ONNX addon is required. Restrict ordinary Node filesystem
    // calls to the installation and disallow writes and child processes.
    const child = spawn(
      node,
      [
        '--permission',
        '--allow-addons',
        '--allow-fs-read=' + directory,
        join(directory, 'worker.mjs'),
      ],
      {
        env: {},
        cwd: directory,
        windowsHide: true,
      },
    )

    this.child = child
    this.onReady = onReady
    this.startup = setTimeout(() => this.close(), 30_000)
    child.on('error', () => this.close())
    child.once('close', () => {
      this.close()
      onClosed()
    })
    child.stdin.on('error', () => this.close())
    child.stderr.resume()
    child.stdout.on('error', () => this.close())
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (part: string) => this.read(part))
  }

  private read(part: string) {
    this.buffer += part
    if (this.buffer.length > 200_000) return this.close()
    const end = this.buffer.indexOf('\n')

    if (end < 0) return
    try {
      const row = JSON.parse(this.buffer.slice(0, end)) as {
        ready?: boolean
        id?: number
        vectors?: unknown
        error?: boolean
      }

      this.buffer = this.buffer.slice(end + 1)
      if (!this.ready && row.ready === true) {
        clearTimeout(this.startup)
        this.ready = true
        this.onReady()

        return
      }
      const job = this.pending[0]

      if (!job || job.id !== row.id) return this.close()
      if (row.error === true) {
        this.pending.shift()
        clearTimeout(job.timer)
        job.reject(unavailable())

        return this.send()
      }
      if (
        !Array.isArray(row.vectors) ||
        job.count !== row.vectors.length ||
        !row.vectors.every(validVector)
      )
        return this.close()
      this.pending.shift()
      clearTimeout(job.timer)
      job.resolve(row.vectors)
      this.send()
    } catch {
      this.close()
    }
  }

  private send() {
    const job = this.pending[0]

    if (!job) return
    this.child.stdin.write(job.input)
    job.input = ''
  }

  async encode(texts: string[], timeoutMs: number): Promise<number[][]> {
    if (
      !this.ready ||
      this.pending.length >= 8 ||
      !Number.isFinite(timeoutMs) ||
      timeoutMs <= 0 ||
      !texts.length ||
      texts.length > 16 ||
      texts.some((t) => !t.trim() || t.length > 1000)
    )
      throw unavailable()

    return new Promise((resolve, reject) => {
      const id = ++this.next
      const timer = setTimeout(
        () => {
          const pos = this.pending.findIndex((j) => j.id === id)

          if (pos < 0) return
          // One over-budget batch must not tear down other callers. Drain
          // its late response in order, restarting only for a wedged process.
          if (pos === 0) this.pending[0]!.timer = setTimeout(() => this.close(), 5000)
          else this.pending.splice(pos, 1)
          reject(unavailable())
        },
        Math.min(2000, timeoutMs),
      )

      this.pending.push({
        id,
        timer,
        input: JSON.stringify({ id, texts }) + '\n',
        count: texts.length,
        resolve,
        reject,
      })
      if (this.pending.length === 1) this.send()
    })
  }

  close() {
    if (this.closed) return
    this.closed = true
    this.ready = false
    clearTimeout(this.startup)
    for (const job of this.pending.splice(0)) {
      clearTimeout(job.timer)
      job.reject(unavailable())
    }
    this.child.stdin.destroy()
    this.child.kill()
  }
}

let client: WorkerClient | undefined
let current = ''
let retryAt = 0
let failed = false
let onFailure: (() => void) | undefined

export type EncoderStatus = 'off' | 'loading' | 'ready' | 'failed'

/** The host logs failures: Electron shares this file and has no backend logger. */
export function watchEncoderFailure(listener?: () => void) {
  onFailure = listener
}

// One notice per outage. Background retries of a broken installation stay silent.
function reportFailure() {
  retryAt = Date.now() + 30_000
  if (failed) return
  failed = true
  onFailure?.()
}

/** State of this process only. Reading it never starts or restarts the worker. */
export function encoderStatus(directory?: string): EncoderStatus {
  if (!directory) return 'off'
  if (!isAbsolute(directory)) return 'failed'
  if (directory === current && client?.ready) return 'ready'

  return directory === current && failed ? 'failed' : 'loading'
}

export function closeLocalEncoder() {
  const previous = client

  client = undefined
  previous?.close()
  retryAt = 0
  failed = false
  current = ''
}

/** Cold starts and failures are lexical-only. A missing model cannot stall a turn. */
export function localEncoder(directory?: string): Encoder | undefined {
  if (directory !== current) closeLocalEncoder()
  if (!directory || !isAbsolute(directory)) return
  current = directory
  if (!client && Date.now() >= retryAt) {
    try {
      const worker = new WorkerClient(
        directory,
        () => {
          if (client === worker) failed = false
        },
        () => {
          if (client !== worker) return
          client = undefined
          reportFailure()
        },
      )

      client = worker
    } catch {
      reportFailure()
    }
  }

  return client?.ready ? client : undefined
}
