// Which sessions may spend the terminal's key right now (MEP-1735). Each prompt the server sends
// says whose own request it is; only this account's opens the key, and the next prompt decides
// again. Without the mark (an older server, a teammate, an unknown author) the key stays closed.
import { createHash } from 'node:crypto'

import { isOwnRequest, OWN_REQUEST_META } from '../../../shared/mexerica/terminal-key.ts'

import type { SocketEvent, SocketLike } from '../../main/local-runtime/tunnel-streams.ts'

type Frame = {
  id?: unknown
  method?: unknown
  params?: {
    sessionId?: unknown
    requestId?: unknown
    quiet?: unknown
    _meta?: Record<string, unknown>
  }
}

/** Asks the runtime to say when it takes a prompt, which it answers with `ACCEPTED`. */
const ACKNOWLEDGE = 'ai.nuphos/acknowledgePrompt'
const ACCEPTED = '_openab/session/prompt_accepted'

/** The credentials folder OpenAB gives that session (`session_credentials_dir`), by its name. */
export const sessionFolder = (sessionId: string) =>
  createHash('sha256')
    .update(`acp:${sessionId.replace(/^sess_/u, 'acp_')}`)
    .digest('hex')
    .slice(0, 32)

export class TerminalKeyGrants {
  private readonly folders = new Set<string>()
  /** Own prompts the runtime has not taken yet. */
  private readonly asked = new Map<string, Promise<boolean>>()

  /** Whether that session spends the key, or is about to. */
  has(folder: string) {
    return this.folders.has(folder) || this.asked.has(folder)
  }

  /** Whether a request of that session may spend it, once a prompt on its way is settled. */
  async may(folder: string) {
    await this.asked.get(folder)

    return this.folders.has(folder)
  }

  /**
   * An own prompt opens the key only once the runtime takes it: one refused as busy must not pay
   * for the turn that is running, which can be a teammate's. Returns how to settle it.
   */
  ask(sessionId: string): (taken: boolean) => void {
    const folder = sessionFolder(sessionId)
    let done: (taken: boolean) => void = () => {}
    const promise = new Promise<boolean>((resolve) => {
      done = resolve
    })

    this.asked.set(folder, promise)

    return (taken) => {
      if (this.asked.get(folder) === promise) {
        this.asked.delete(folder)
        if (taken) this.folders.add(folder)
      }
      done(taken)
    }
  }

  shut(sessionId: string) {
    this.asked.delete(sessionFolder(sessionId))
    this.folders.delete(sessionFolder(sessionId))
  }

  clear() {
    this.asked.clear()
    this.folders.clear()
  }
}

function read(data: string): Frame | undefined {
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
  /** By request id: this socket's own prompts still waiting for the runtime. */
  const waiting = new Map<unknown, (taken: boolean) => void>()
  const settle = (id: unknown, taken: boolean) => {
    waiting.get(id)?.(taken)
    waiting.delete(id)
  }

  socket.addEventListener('message', ({ data }) => {
    const frame = waiting.size > 0 && typeof data === 'string' ? read(data) : undefined

    if (frame?.method === ACCEPTED) settle(frame.params?.requestId, true)
    // Its answer, a refusal when nothing said it was taken; an agent's own request has a method.
    else if (frame && frame.method === undefined) settle(frame.id, false)
  })
  socket.addEventListener('close', () => {
    for (const id of waiting.keys()) settle(id, false)
  })

  return {
    get readyState() {
      return socket.readyState
    },
    send(data) {
      // Most frames are not a prompt: only one that could be is parsed.
      const frame =
        typeof data === 'string' && data.includes('session') && data.includes('params')
          ? read(data)
          : undefined
      const sessionId = frame?.params?.sessionId
      const prompt = frame?.method === 'session/prompt'
      const steer = frame?.method === '_openab/session/steer'

      if (!frame || typeof sessionId !== 'string' || (!prompt && !steer)) return socket.send(data)
      const meta = frame.params?._meta
      const mark = meta?.[OWN_REQUEST_META]
      const user = account()
      const own = active() && Boolean(user) && isOwnRequest(mark) && mark.owner === user

      if (own && prompt) waiting.set(frame.id, grants.ask(sessionId))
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
      if (own && prompt) meta[ACKNOWLEDGE] = true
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
