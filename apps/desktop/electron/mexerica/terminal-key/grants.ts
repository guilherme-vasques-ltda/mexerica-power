// Which sessions may spend the terminal's key right now (MEP-1735). Each prompt the server sends
// says whose own request it is; only this account's opens the key, and the next prompt decides
// again. Without the mark (an older server, a teammate, an unknown author) the key stays closed.
import { createHash } from 'node:crypto'

import { isOwnRequest, OWN_REQUEST_META } from '../../../shared/mexerica/terminal-key.ts'

import type { SocketEvent, SocketLike } from '../../main/local-runtime/tunnel-streams.ts'

type Frame = {
  id?: unknown
  method?: unknown
  params?: { sessionId?: unknown; quiet?: unknown; _meta?: Record<string, unknown> }
}

/** The credentials folder OpenAB gives that session (`session_credentials_dir`), by its name. */
export const sessionFolder = (sessionId: string) =>
  createHash('sha256')
    .update(`acp:${sessionId.replace(/^sess_/u, 'acp_')}`)
    .digest('hex')
    .slice(0, 32)

export class TerminalKeyGrants {
  private readonly folders = new Set<string>()

  has(folder: string) {
    return this.folders.has(folder)
  }

  open(sessionId: string) {
    this.folders.add(sessionFolder(sessionId))
  }

  shut(sessionId: string) {
    this.folders.delete(sessionFolder(sessionId))
  }

  clear() {
    this.folders.clear()
  }
}

function read(data: string): Frame | undefined {
  // JSON escapes: a method is only trusted from the parsed frame, but most frames are neither.
  if (!data.includes('session') || !data.includes('params')) return
  try {
    const frame = JSON.parse(data) as Frame | null

    return frame && typeof frame === 'object' && !Array.isArray(frame) ? frame : undefined
  } catch {
    return undefined
  }
}

/**
 * An agent's socket with its prompts followed. The mark never reaches the agent. New text for a
 * running turn that spends the key must carry the mark too: any other is answered here as not
 * taken, before delivery, so the server sends it as a turn of its own.
 */
export function followOwnRequests(
  socket: SocketLike,
  grants: TerminalKeyGrants,
  account: () => string | null | undefined,
  /** Whether this agent runs on the terminal's key; any other only has the mark taken off. */
  active: () => boolean,
): SocketLike {
  const listeners = new Set<(event: SocketEvent) => void>()

  return {
    get readyState() {
      return socket.readyState
    },
    send(data) {
      const frame = typeof data === 'string' ? read(data) : undefined
      const sessionId = frame?.params?.sessionId
      const prompt = frame?.method === 'session/prompt'
      const steer = frame?.method === '_openab/session/steer'

      if (!frame || typeof sessionId !== 'string' || (!prompt && !steer)) return socket.send(data)
      const meta = frame.params?._meta
      const mark = meta?.[OWN_REQUEST_META]
      const user = account()
      const own = active() && Boolean(user) && isOwnRequest(mark) && mark.owner === user

      if (own && prompt) grants.open(sessionId)
      else if (prompt) grants.shut(sessionId)
      else if (!own && frame.params?.quiet !== true && grants.has(sessionFolder(sessionId))) {
        const reply = JSON.stringify({
          jsonrpc: '2.0',
          id: frame.id,
          result: { outcome: 'promptRequired', reason: 'anotherAuthor', preDeliveryRefusal: true },
        })

        queueMicrotask(() => {
          for (const listener of listeners) listener({ data: reply })
        })

        return
      }
      if (mark === undefined || !meta) return socket.send(data)
      Reflect.deleteProperty(meta, OWN_REQUEST_META)
      socket.send(JSON.stringify(frame))
    },
    close(code, reason) {
      socket.close(code, reason)
    },
    ...(socket.terminate ? { terminate: () => socket.terminate?.() } : {}),
    addEventListener(type, listener) {
      if (type === 'message') listeners.add(listener)
      socket.addEventListener(type, listener)
    },
  }
}
