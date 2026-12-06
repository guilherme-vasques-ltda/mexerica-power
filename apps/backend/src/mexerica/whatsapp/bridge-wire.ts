import { timingSafeEqual } from 'node:crypto'

/** The line format shared with the bridge, and how the server dials it. */
export const MAX_FRAME_BYTES = 16 * 1024 * 1024

export type BridgeTransport = {
  write(data: string): void
  close(): void
}

export type BridgeDial = (handlers: {
  data(chunk: Uint8Array): void
  close(): void
}) => Promise<BridgeTransport>

export class BridgeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

export type Frame =
  | { t: 'req'; id: number; m: string; p?: unknown }
  | { t: 'res'; id: number; ok: boolean; r?: unknown; e?: { code?: unknown; message?: unknown } }
  | { t: 'evt'; e: string; p?: unknown }

export function parseFrame(line: string): Frame | undefined {
  try {
    const value = JSON.parse(line) as Record<string, unknown>

    if (value?.t === 'req' && Number.isSafeInteger(value.id) && typeof value.m === 'string') {
      return value as Frame
    }
    if (value?.t === 'res' && Number.isSafeInteger(value.id)) return value as Frame
    if (value?.t === 'evt' && typeof value.e === 'string') return value as Frame
  } catch {
    return undefined
  }

  return undefined
}

/** Parses a dial address: only `unix:/abs/path`; the bridge never listens on the network. */
export function bridgeAddress(url: string): { unix: string } {
  if (!url.startsWith('unix:')) throw new BridgeError('bad_address', 'use unix:/absolute/path')
  const path = url.slice('unix:'.length)

  if (!path.startsWith('/')) throw new BridgeError('bad_address', 'unix path must be absolute')

  return { unix: path }
}

/** Dials the bridge with Bun's socket API. */
export function dialBridge(url: string): BridgeDial {
  const address = bridgeAddress(url)

  return async (handlers) => {
    let pending = Buffer.alloc(0)
    const holder: { socket?: { write(data: Uint8Array): number; end(): void } } = {}
    const flush = () => {
      if (!holder.socket || !pending.length) return
      pending = pending.subarray(Math.max(holder.socket.write(pending), 0))
    }
    const callbacks = {
      data: (_s: unknown, chunk: Uint8Array) => {
        handlers.data(chunk)
      },
      drain: () => {
        flush()
      },
      close: () => {
        handlers.close()
      },
      error: () => {
        handlers.close()
      },
    }

    const socket = await Bun.connect({ unix: address.unix, socket: callbacks })

    holder.socket = socket

    return {
      write(data) {
        pending = Buffer.concat([pending, Buffer.from(data)])
        flush()
      },
      close: () => {
        socket?.end()
      },
    }
  }
}

export type BridgeMedia = {
  type: string
  seconds: number
  bytes: number
  mimetype: string
  /** Only on a document from a newer bridge: its file name, already without path. */
  name?: string
}

/** What a bridge announced in its \`hello\`; an older bridge announces nothing. */
export function featuresOf(value: unknown): ReadonlySet<string> {
  return new Set(
    Array.isArray(value)
      ? value.filter((name): name is string => typeof name === 'string').slice(0, 32)
      : [],
  )
}

/** Whether a peer's proof matches, compared in constant time. */
export function sameProof(expected: string, given: unknown): boolean {
  return (
    typeof given === 'string' &&
    /^[0-9a-f]{64}$/.test(given) &&
    timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(given, 'hex'))
  )
}
