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

/** Parses a dial address: `unix:/abs/path` or `tcp://host:port`. */
export function bridgeAddress(url: string): { unix: string } | { hostname: string; port: number } {
  if (url.startsWith('unix:')) {
    const path = url.slice('unix:'.length)

    if (!path.startsWith('/')) throw new BridgeError('bad_address', 'unix path must be absolute')

    return { unix: path }
  }
  const parsed = new URL(url)

  if (parsed.protocol !== 'tcp:' || !parsed.port) {
    throw new BridgeError('bad_address', 'use unix:/path or tcp://host:port')
  }

  return { hostname: parsed.hostname.replace(/^\[|\]$/g, ''), port: Number(parsed.port) }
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

    const socket =
      'unix' in address
        ? await Bun.connect({ unix: address.unix, socket: callbacks })
        : await Bun.connect({ hostname: address.hostname, port: address.port, socket: callbacks })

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
