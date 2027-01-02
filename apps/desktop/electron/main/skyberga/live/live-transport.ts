// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type {
  LiveConfig,
  LiveError,
  LivePauseReason,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { LiveToolV15 } from '../../../../../../packages/skyberga/src/v1.5.ts'
import type { PersonNote } from '../../../../shared/mexerica/skyberga-notes.ts'
import type { DuplexUsage } from './duplex-usage.ts'

export const pcmRate = 16_000
export const playbackRate = 24_000
export const maxAudioBytes = 32_000
export const maxFrameBytes = 384 * 1024

/** Hands the request to Skyberga's own conversation. It acts on nothing by itself, so no route of the contract has it. */
export const ASK_BOT = 'ask_bot' as const
export type ToolCall = { id: string; tool: LiveToolV15 | typeof ASK_BOT; input: unknown }
export type Speaker = 'user' | 'model'
/** Why a tool did not run, in words the model can turn into a plain sentence for the person. */
export const TOOL_REFUSALS = Object.freeze([
  'invalid_request',
  'already_handled',
  'busy',
  'live_paused',
  'screen_unavailable',
  'actions_disabled',
  'apps_off',
  'show_mode',
  'not_found',
  'app_unsure',
  'cancelled',
  'approval_expired',
  'protected_app',
  'macos_asks',
  'person_busy',
  'target_changed',
  'unconfirmed',
  'failed',
  'act_only',
  'locked',
] as const)
export type ToolRefusal = (typeof TOOL_REFUSALS)[number]
export type ToolOutcome = { ok: true } | { ok: false; reason: ToolRefusal }
/** What the model hears. `read_note`: nothing was done yet, as it did not have the note of this app. */
export type ToolReply = ToolOutcome | { ok: false; reason: 'read_note'; personNote: PersonNote }
export const toolDone: ToolOutcome = Object.freeze({ ok: true })
export const refused = (reason: ToolRefusal): ToolOutcome => ({ ok: false, reason })
export type Events = {
  audio(bytes: Uint8Array): void
  done(): void
  voice(): void
  disconnected(reason?: LivePauseReason): void
  speaking?(value: boolean): void
  tool(call: ToolCall): Promise<ToolReply>
  /** The line so far of what the person said or what the model answered, when transcribed. */
  caption?(speaker: Speaker, text: string): void
  duplexUsage?(usage: DuplexUsage, final: boolean): void
  /** The conversation to take up, as `remember` gave it before a pause. */
  previous?: string
  /** What takes this conversation up again on a new connection, or null when it cannot be. */
  remember?(handle: string | null): void
}
export type LiveTransport = {
  directAudio?: { activate(): void }
  audio(bytes: Uint8Array): boolean
  frame(bytes: Uint8Array): boolean
  /** Text for the model to answer aloud. Only on providers that can act. */
  tell?(text: string): boolean
  mute(): void
  interrupt(): void
  close(): void
}
export type Connect = (
  config: LiveConfig,
  signal: AbortSignal,
  events: Events,
) => Promise<LiveTransport>
export type Socket = Pick<
  WebSocket,
  'addEventListener' | 'send' | 'close' | 'readyState' | 'bufferedAmount' | 'binaryType'
>
export type SocketFactory = (url: string, protocols?: string[]) => Socket
export const openSocket: SocketFactory = (url, protocols) => new WebSocket(url, protocols)

export class LiveFault extends Error {
  readonly code: LiveError
  constructor(code: LiveError) {
    super(code)
    this.code = code
  }
}

export function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function decodeAudio(value: unknown): Buffer | null {
  if (
    typeof value !== 'string' ||
    value.length > maxAudioBytes * 2 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value)
  )
    return null
  const bytes = Buffer.from(value, 'base64')

  if (bytes.length > 0 && bytes.length <= maxAudioBytes && bytes.length % 2 === 0) return bytes
  bytes.fill(0)

  return null
}

const captionChars = 4000

/**
 * Puts a provider's transcript pieces together into one line per speaker. A speaker's line
 * starts over when the other one speaks or the turn ends.
 */
export function captionLines(events: Pick<Events, 'caption'>) {
  const lines: Record<Speaker, string> = { user: '', model: '' }
  let last: Speaker | null = null

  return {
    /** A piece of the line, or with `whole` the finished line, which leaves the turn as is. */
    add(speaker: Speaker, piece: unknown, whole = false) {
      if (typeof piece !== 'string' || !piece) return
      if (whole) lines[speaker] = piece.slice(-captionChars)
      else {
        lines[speaker] = (last === speaker ? lines[speaker] + piece : piece).slice(-captionChars)
        last = speaker
      }
      events.caption?.(speaker, lines[speaker])
    },
    end() {
      last = null
    },
  }
}

type Protocol = {
  start: () => unknown
  input: (message: Record<string, unknown>, channel: Incoming) => void
}
type Incoming = Events & { send(value: unknown): boolean; ready(): void; invalidKey(): void }

export function connectSocket(
  config: LiveConfig,
  socket: Socket,
  signal: AbortSignal,
  events: Events,
  protocol: Protocol,
): Promise<{ send(value: unknown): boolean; close(): void }> {
  return new Promise((resolve, reject) => {
    let closed = false
    let ready = false
    const timeout = setTimeout(() => close(), 7000)
    const close = (code?: LiveError, notify = true) => {
      if (closed) return
      closed = true
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      try {
        socket.close()
      } catch {
        // The socket may have already closed.
      }
      if (!ready) reject(new LiveFault(code ?? `${config.provider}_disconnected`))
      else if (notify) events.disconnected()
    }
    const abort = () => close(undefined, false)
    const send = (value: unknown) => {
      if (
        closed ||
        signal.aborted ||
        socket.readyState !== 1 ||
        socket.bufferedAmount > maxFrameBytes
      )
        return false
      try {
        socket.send(JSON.stringify(value))

        return true
      } catch {
        close()

        return false
      }
    }
    const channel: Incoming = {
      ...events,
      disconnected: () => close(),
      send,
      ready: () => {
        if (closed || ready || signal.aborted) return
        ready = true
        clearTimeout(timeout)
        resolve({ send, close: abort })
      },
      invalidKey: () =>
        close(
          config.credentialSource === 'byok'
            ? `${config.provider}_invalid_key`
            : `${config.provider}_disconnected`,
        ),
    }

    socket.binaryType = 'arraybuffer'
    signal.addEventListener('abort', abort, { once: true })
    socket.addEventListener('open', () => {
      if (!send(protocol.start())) close()
    })
    socket.addEventListener('message', (event) => {
      if (closed || signal.aborted) return
      const data: unknown = (event as MessageEvent).data
      const raw =
        typeof data === 'string'
          ? data
          : data instanceof ArrayBuffer
            ? Buffer.from(data).toString('utf8')
            : ''

      if (!raw || raw.length > 1024 * 1024) return close()
      try {
        protocol.input(asObject(JSON.parse(raw)), channel)
      } catch {
        close()
      }
    })
    socket.addEventListener('close', () => close())
    socket.addEventListener('error', () => close())
    if (signal.aborted) abort()
  })
}
