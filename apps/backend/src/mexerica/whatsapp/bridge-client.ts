/* eslint-disable max-lines -- the file was at the limit; the host bridge mode adds its branch */
import { createHmac, randomBytes } from 'node:crypto'

import { sessionRequest } from './bridge-session'
import { BridgeError, featuresOf, MAX_FRAME_BYTES, parseFrame, sameProof } from './bridge-wire'

import type { BridgeDial, BridgeMedia, BridgeTransport, Frame } from './bridge-wire'
import type { SessionVault } from './session-vault'

export { BridgeError, bridgeAddress, dialBridge } from './bridge-wire'
export type { BridgeDial, BridgeTransport } from './bridge-wire'

/**
 * The server's side of the local socket to the WhatsApp bridge (apps/whatsapp-bridge, a separate
 * GPL-3.0 program). This file only speaks the wire: one JSON object per line, requests both ways.
 * Both sides prove the shared token first (`hello`, then `auth`), without sending it. The bridge
 * reads and writes the session through `auth.*` requests answered from the sealed vault here, and
 * only once it proved the token.
 */
/** 2: sockets, `stop`, `logout` and `auth.*` are bound to one pairing attempt (`generation`). */
export const BRIDGE_PROTOCOL_VERSION = 2
const NEWLINE = 0x0a

export type BridgeAccountState = 'connecting' | 'open' | 'closed' | 'logged-out'

export type BridgeEvents = {
  'account.qr': { account: string; generation?: number; qr: string }
  'account.state': {
    account: string
    generation?: number
    state: BridgeAccountState
    reason?: number
    me?: string
  }
  'message.received': {
    account: string
    /** Absent from a bridge before protocol 2's message events; then the number's state decides. */
    generation?: number
    id: string
    chat: string
    sender: string
    fromMe: boolean
    group: boolean
    pushName?: string
    kind: 'text' | 'other'
    text?: string
    /** Host notice (MEP-397): HMAC of the chat; the address never leaves the bot computer. */
    chatKey?: string
    /** An audio or video, metadata only, from a bridge that announces `media.upload`. */
    media?: BridgeMedia
    timestamp: number
  }
  /** A message from before the link (history), from a bridge that announces `message.history`. */
  'message.history': BridgeEvents['message.received']
}

type Listener<K extends keyof BridgeEvents> = (payload: BridgeEvents[K]) => void

/** Same construction as the bridge's: HMAC of the token over the role and both nonces. */
export function handshakeProof(token: string, role: 'bridge' | 'server', a: string, b: string) {
  return createHmac('sha256', token).update(`mexerica-whatsapp\n${role}\n${a}\n${b}`).digest('hex')
}

/**
 * One authenticated connection to the bridge. `connect` resolves after the bridge accepted the
 * token; a closed connection rejects every pending request and calls `onClose` once.
 */
export class BridgeClient {
  private transport?: BridgeTransport
  private buffer = new Uint8Array(0)
  private readonly decoder = new TextDecoder()
  private nextId = 1
  private readonly pending = new Map<
    number,
    { resolve(v: unknown): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> }
  >()
  private readonly listeners = new Map<string, Set<(payload: never) => void>>()
  private readonly queues = new Map<string, Promise<unknown>>()
  private closed = false
  /** What the bridge announced in its `hello`; empty for a bridge older than the list. */
  features: ReadonlySet<string> = new Set()
  private authenticated = false
  onClose?: () => void

  constructor(
    private readonly options: {
      dial: BridgeDial
      token: string
      /** Absent on the host bridge (MEP-397): the session lives on the bot's computer. */
      vault?: SessionVault
      /**
       * Whether reads and writes of this attempt's session are still allowed; a retired attempt
       * (a number turned off or paired again) is refused, whichever server copy turned it off.
       */
      admit?: (bot: string, generation: number) => Promise<boolean>
      timeoutMs?: number
    },
  ) {}

  async connect(): Promise<{ bridge: string }> {
    this.transport = await this.options.dial({
      data: (chunk) => {
        this.onData(chunk)
      },
      close: () => {
        this.shutdown()
      },
    })
    if (!this.options.vault) {
      // Host bridge: the tunnel already proved this computer, so there is no token to prove.
      this.authenticated = true
      const told = (await this.request('host.features', {}, 15_000).catch((error: unknown) => {
        if ((error as { code?: unknown })?.code === 'closed') throw error

        return null
      })) as { features?: unknown } | null

      // A component older than the question refuses it, and has exactly these.
      this.features = Array.isArray(told?.features)
        ? featuresOf(told.features)
        : new Set([
            'media.revision',
            'media.staged',
            'media.files',
            'message.history',
            'contact.picture',
          ])

      return { bridge: 'host' }
    }
    const client = randomBytes(32).toString('hex')
    const hello = (await this.request('hello', {
      client,
      protocol: BRIDGE_PROTOCOL_VERSION,
    }).catch((error: unknown) => {
      this.close()
      throw error
    })) as Partial<Record<'protocol' | 'bridge' | 'server' | 'proof' | 'features', unknown>>

    if (hello?.protocol !== BRIDGE_PROTOCOL_VERSION) {
      this.close()
      throw new BridgeError('protocol_mismatch', 'bridge speaks another protocol version')
    }
    const server = typeof hello.server === 'string' ? hello.server : ''

    if (
      !/^[0-9a-f]{64}$/.test(server) ||
      !sameProof(handshakeProof(this.options.token, 'bridge', client, server), hello.proof)
    ) {
      this.close()
      throw new BridgeError('unauthorized', 'the bridge did not prove the shared token')
    }
    await this.request('auth', {
      proof: handshakeProof(this.options.token, 'server', server, client),
    }).catch((error: unknown) => {
      this.close()
      throw error
    })
    this.authenticated = true
    this.features = featuresOf(hello.features)

    return { bridge: typeof hello.bridge === 'string' ? hello.bridge : '' }
  }

  on<K extends keyof BridgeEvents>(event: K, listener: Listener<K>): () => void {
    const set = this.listeners.get(event) ?? new Set()

    set.add(listener)
    this.listeners.set(event, set)

    return () => set.delete(listener)
  }

  request(method: string, params?: unknown, timeoutMs?: number): Promise<unknown> {
    if (this.closed || !this.transport) {
      return Promise.reject(new BridgeError('closed', 'bridge not connected'))
    }
    const id = this.nextId++
    const wait = timeoutMs ?? this.options.timeoutMs ?? 30_000
    const transport = this.transport

    const line = `${JSON.stringify({ t: 'req', id, m: method, p: params })}\n`

    if (Buffer.byteLength(line) > MAX_FRAME_BYTES) {
      return Promise.reject(new BridgeError('too_large', 'request exceeds the frame size'))
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new BridgeError('timeout', `${method} timed out`))
      }, wait)

      this.pending.set(id, { resolve, reject, timer })
      transport.write(line)
    })
  }

  close(): void {
    this.transport?.close()
    this.shutdown()
  }

  private shutdown(): void {
    if (this.closed) return
    this.closed = true
    for (const [id, waiting] of this.pending) {
      clearTimeout(waiting.timer)
      waiting.reject(new BridgeError('closed', 'bridge connection closed'))
      this.pending.delete(id)
    }
    this.onClose?.()
  }

  private onData(chunk: Uint8Array): void {
    if (this.closed) return
    const joined = new Uint8Array(this.buffer.length + chunk.length)

    joined.set(this.buffer)
    joined.set(chunk, this.buffer.length)
    let start = 0
    let newline = joined.indexOf(NEWLINE)

    while (newline !== -1) {
      const line = this.decoder.decode(joined.subarray(start, newline))
      const frame = newline - start > MAX_FRAME_BYTES ? undefined : parseFrame(line)

      if (line.trim() && !frame) {
        this.close()

        return
      }
      if (frame) this.receive(frame)
      if (this.closed) return
      start = newline + 1
      newline = joined.indexOf(NEWLINE, start)
    }
    this.buffer = joined.slice(start)
    if (this.buffer.length > MAX_FRAME_BYTES) this.close()
  }

  private receive(frame: Frame): void {
    if (frame.t === 'res') {
      const waiting = this.pending.get(frame.id)

      if (!waiting) return
      this.pending.delete(frame.id)
      clearTimeout(waiting.timer)
      if (frame.ok) waiting.resolve(frame.r)
      else {
        const code = typeof frame.e?.code === 'string' ? frame.e.code : 'failed'
        const message = typeof frame.e?.message === 'string' ? frame.e.message : 'bridge error'

        waiting.reject(new BridgeError(code, message))
      }

      return
    }
    if (!this.authenticated) {
      if (frame.t === 'req') {
        this.transport?.write(
          `${JSON.stringify({ t: 'res', id: frame.id, ok: false, e: { code: 'unauthorized', message: 'unauthorized' } })}\n`,
        )
      }

      return
    }
    if (frame.t === 'evt') {
      for (const listener of this.listeners.get(frame.e) ?? []) {
        try {
          ;(listener as (payload: unknown) => void)(frame.p)
        } catch {
          // A listener's failure must not break the connection.
        }
      }

      return
    }
    void this.answer(frame)
  }

  private async answer(frame: { id: number; m: string; p?: unknown }): Promise<void> {
    let reply: string

    try {
      const result = await this.handle(frame.m, frame.p)

      reply = JSON.stringify({ t: 'res', id: frame.id, ok: true, r: result })
      if (Buffer.byteLength(reply) > MAX_FRAME_BYTES)
        throw new BridgeError('too_large', 'too large')
    } catch (error) {
      const code = error instanceof BridgeError ? error.code : 'internal'

      reply = JSON.stringify({ t: 'res', id: frame.id, ok: false, e: { code, message: code } })
    }
    if (!this.closed) this.transport?.write(`${reply}\n`)
  }

  /** Session requests from the bridge run one at a time per account, in arrival order. */
  private handle(method: string, params: unknown): Promise<unknown> {
    if (!this.options.vault) {
      return Promise.reject(
        new BridgeError('session_is_local', 'the session lives on the bot computer'),
      )
    }
    const request = sessionRequest(this.options.vault, method, params)

    if (request instanceof BridgeError) return Promise.reject(request)
    const { admit } = this.options
    const run =
      admit && method !== 'auth.clear'
        ? async () => {
            if (!(await admit(request.bot, request.generation))) {
              throw new BridgeError('retired', 'session retired')
            }

            return request.run()
          }
        : request.run
    const previous = this.queues.get(request.account) ?? Promise.resolve()
    const next = previous.then(run, run)
    const settled = next.catch(() => {})

    this.queues.set(request.account, settled)
    void settled.then(() => {
      if (this.queues.get(request.account) === settled) this.queues.delete(request.account)
    })

    return next
  }
}
