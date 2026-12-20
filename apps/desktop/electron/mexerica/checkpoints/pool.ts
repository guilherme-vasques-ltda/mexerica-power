// The one worker that makes the copies (MEP-1305), and a queue per folder: `begin`, `end` and the
// sweep of one folder never run at the same time. A worker that cannot start turns copies off
// for the session instead of making them on the main process.
import { Worker } from 'node:worker_threads'

import type { WorkerReply, WorkerRequest } from './worker.ts'

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void }

export class CheckpointPool {
  private worker: Worker | undefined
  private broken = false
  private next = 1
  private readonly pending = new Map<number, Pending>()
  private readonly queues = new Map<string, Promise<unknown>>()
  private readonly url: URL

  constructor(url: URL) {
    this.url = url
  }

  get available() {
    return !this.broken
  }

  private spawn(): Worker | undefined {
    if (this.broken) return
    if (this.worker) return this.worker
    try {
      const worker = new Worker(this.url)

      worker.unref()
      worker.on('message', (reply: WorkerReply) => {
        const waiting = this.pending.get(reply.id)

        this.pending.delete(reply.id)
        if (reply.ok) waiting?.resolve(reply.value)
        else waiting?.reject(new Error('Copy failed'))
      })
      worker.on('error', () => this.fail())
      worker.on('exit', () => {
        if (this.worker === worker) this.worker = undefined
        this.rejectAll()
      })
      this.worker = worker

      return worker
    } catch {
      this.fail()
    }
  }

  private fail() {
    this.broken = true
    this.rejectAll()
    void this.worker?.terminate()
    this.worker = undefined
  }

  private rejectAll() {
    for (const waiting of this.pending.values()) waiting.reject(new Error('Copies are off'))
    this.pending.clear()
  }

  private call<T>(op: string, args: unknown[], signal?: AbortSignal): Promise<T> {
    const worker = this.spawn()

    if (!worker) return Promise.reject(new Error('Copies are off'))
    const id = this.next++

    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject })
      worker.postMessage({ id, op, args } satisfies WorkerRequest)
      const abort = () => worker.postMessage({ abort: id } satisfies WorkerRequest)

      if (signal?.aborted) abort()
      else signal?.addEventListener('abort', abort, { once: true })
    })
  }

  /** Runs `op` after whatever this folder already waits on; a failure does not stop the queue. */
  run<T>(key: string, op: string, args: unknown[], signal?: AbortSignal): Promise<T> {
    const previous = this.queues.get(key) ?? Promise.resolve()
    const task = previous.catch(() => {}).then(() => this.call<T>(op, args, signal))
    const settled = task.catch(() => {})

    this.queues.set(key, settled)
    void settled.then(() => {
      if (this.queues.get(key) === settled) this.queues.delete(key)
    })

    return task
  }

  async close() {
    const worker = this.worker

    this.worker = undefined
    this.rejectAll()
    await worker?.terminate()
  }
}
