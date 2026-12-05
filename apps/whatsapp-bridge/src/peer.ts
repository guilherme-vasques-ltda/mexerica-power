// SPDX-License-Identifier: GPL-3.0-only
// Copyright 2026 Guilherme Vasques Ltda. Part of the Mexerica WhatsApp bridge (see ../LICENSE).

import { encodeFrame, MAX_FRAME_BYTES, ProtocolError, type Frame } from './protocol'

export type Handler = (params: unknown) => Promise<unknown> | unknown

type Pending = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

/** One side of an authenticated connection: answers requests and sends its own. */
export class Peer {
  private nextId = 1
  private readonly pending = new Map<number, Pending>()
  private closed = false

  constructor(
    private readonly write: (data: string) => void,
    private readonly handlers: Record<string, Handler>,
    private readonly timeoutMs = 15_000,
  ) {}

  request(method: string, params?: unknown): Promise<unknown> {
    if (this.closed) return Promise.reject(new ProtocolError('closed', 'connection closed'))
    const id = this.nextId++

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new ProtocolError('timeout', `${method} timed out`))
      }, this.timeoutMs)

      const line = encodeFrame({ t: 'req', id, m: method, p: params })

      if (Buffer.byteLength(line) > MAX_FRAME_BYTES) {
        clearTimeout(timer)
        reject(new ProtocolError('too_large', 'request exceeds the frame size'))

        return
      }
      this.pending.set(id, { resolve, reject, timer })
      this.write(line)
    })
  }

  event(name: string, payload: unknown): void {
    if (!this.closed) this.write(encodeFrame({ t: 'evt', e: name, p: payload }))
  }

  async receive(frame: Frame): Promise<void> {
    if (frame.t === 'res') {
      const waiting = this.pending.get(frame.id)

      if (!waiting) return
      this.pending.delete(frame.id)
      clearTimeout(waiting.timer)
      if (frame.ok) waiting.resolve(frame.r)
      else waiting.reject(new ProtocolError(frame.e.code, frame.e.message))

      return
    }
    if (frame.t !== 'req') return
    const handler = Object.hasOwn(this.handlers, frame.m) ? this.handlers[frame.m] : undefined

    if (!handler) {
      this.reply(frame.id, new ProtocolError('unknown_method', 'unknown method'))

      return
    }
    try {
      this.reply(frame.id, undefined, await handler(frame.p))
    } catch (error) {
      this.reply(frame.id, error instanceof Error ? error : new Error('failed'))
    }
  }

  close(): void {
    this.closed = true
    for (const [id, waiting] of this.pending) {
      clearTimeout(waiting.timer)
      waiting.reject(new ProtocolError('closed', 'connection closed'))
      this.pending.delete(id)
    }
  }

  private reply(id: number, error?: Error, result?: unknown): void {
    if (this.closed) return
    if (!error) {
      const line = encodeFrame({ t: 'res', id, ok: true, r: result })

      if (Buffer.byteLength(line) <= MAX_FRAME_BYTES) {
        this.write(line)

        return
      }
      error = new ProtocolError('too_large', 'answer exceeds the frame size')
    }
    const code = error instanceof ProtocolError ? error.code : 'internal'
    const message = error instanceof ProtocolError ? error.message : 'request failed'

    this.write(encodeFrame({ t: 'res', id, ok: false, e: { code, message } }))
  }
}
