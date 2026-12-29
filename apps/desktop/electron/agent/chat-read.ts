// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  streamErrorContext,
  AGENT_STREAM_DONE_EVENT,
  AGENT_TURN_COMPLETE_EVENT,
  CHAT_STREAM_IDLE_TIMEOUT_MS,
  CHAT_STREAM_NO_CONTENT_TIMEOUT_MS,
} from './chat-shared.ts'
import { agentHttpProductEvent, formatAgentSseError, parseSseEvent } from './stream-errors.ts'

import type { ChatStreamCtx } from './chat-shared.ts'

// An unresumable stream is gone for good: the catch-up poll shows its stored transcript, or
// re-attaches if the run is still active (#3713).
const NON_RETRYABLE_ERROR_CODES = new Set([
  'runtime_usage_exhausted',
  'runtime_disk_full',
  'message_too_large',
  'stream_unresumable',
])

export type ChatReadResult =
  | { kind: 'stop' }
  | {
      kind: 'read'
      idleTimedOut: boolean
      /** Heartbeats kept arriving but no SSE frame did, for long enough that the
       *  producer behind this stream is gone rather than slow. */
      contentStalled: boolean
      needsFreshRetry: boolean
      /** The failure is one a retry cannot fix, such as a provider out of usage. */
      retryForbidden?: boolean
      streamUnavailable?: boolean
      freshRetryReason: string | null
      interruptionFrame?: Record<string, unknown>
    }

/** Drain one chat SSE response body, forwarding frames to the renderer. */
export async function consumeChatStream(
  ctx: ChatStreamCtx,
  res: Response,
  shouldResume: boolean,
): Promise<ChatReadResult> {
  const { streamId, sessionId, state, emit } = ctx

  if (!res.body) {
    throw new Error('Agent chat response had no readable body after successful headers.')
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  // Set when the backend signals a mid-stream failure via an SSE error
  // frame (owner replica died, Redis tail failed, sandbox crashed, model
  // errored, etc.). After the read loop we can only follow the same turn.
  let needsFreshRetry = false
  let retryForbidden = false
  let streamUnavailable = false
  let freshRetryReason: string | null = null
  let interruptionFrame: Record<string, unknown> | undefined

  // Content watchdog: reset by SSE frames only, never by heartbeats. Reconnecting
  // would just re-attach to the same dead run, so this one ends the stream.
  let contentStalled = false
  let contentTimer: ReturnType<typeof setTimeout> | undefined
  const armContentTimer = () => {
    if (contentTimer) clearTimeout(contentTimer)
    contentTimer = setTimeout(() => {
      contentStalled = true
      console.warn('[agent] chat stream carried only heartbeats past timeout; ending', {
        streamId,
        sessionId,
        resumeFrom: state.resumeFrom,
      })
      reader.cancel(new Error('chat stream content stalled')).catch(() => {})
    }, CHAT_STREAM_NO_CONTENT_TIMEOUT_MS)
  }

  const handleRawEvent = (raw: string): 'stop' | undefined => {
    try {
      const parsed = parseSseEvent(raw)

      if (parsed) {
        ctx.noteFirstFrame()
        // A real frame — not a heartbeat comment — so the producer is alive.
        armContentTimer()
        const data = parsed as Record<string, unknown>

        if (data.type === AGENT_TURN_COMPLETE_EVENT) {
          // This is the semantic terminal frame. atlas-stream-done only closes
          // the transport envelope, so losing it must not turn an already
          // delivered answer into a failed turn or trigger a full replay.
          state.terminalEventDetected = true
        }
        // Mexerica (MEP-1539): refused or stopped after the response opened, before anything was
        // stored, so the text goes back to the message box.
        if (data.notStored === true) {
          const code = typeof data.errorCode === 'string' ? data.errorCode : undefined
          let reason: 'model' | 'update' | 'stopped' = 'stopped'

          if (code) reason = code === 'topic_runtime_outdated' ? 'update' : 'model'
          const message = typeof data.errorText === 'string' ? data.errorText : ''

          emit({ type: 'topic-send-refused', reason, message })

          return 'stop'
        }
        if (data.type === 'error') {
          // A refusal the backend could only make after the stream opened
          // (e.g. it reattached a parked continuation first) is the same
          // product event as the HTTP refusal.
          const productEvent = agentHttpProductEvent(data)

          if (productEvent) {
            emit(productEvent)

            return 'stop'
          }
          // The answer is already delivered, so a trailing error frame can only
          // be about the transport that carried it. Whatever its code, it must
          // not reopen a finished turn.
          if (state.terminalEventDetected) {
            console.warn('[agent] ignoring trailing stream error after turn completion', {
              streamId,
              sessionId,
              errorCode: data.errorCode,
              resumeFrom: state.resumeFrom,
            })

            return
          }
          needsFreshRetry = true
          // Resending would fail the same way.
          if (NON_RETRYABLE_ERROR_CODES.has(String(data.errorCode))) retryForbidden = true
          if (data.errorCode === 'stream_unresumable') streamUnavailable = true
          freshRetryReason = formatAgentSseError(
            data,
            streamErrorContext(ctx, 'sse_error_frame', shouldResume),
          )

          return
        }
        state.resumeFrom += 1
        state.reconnectAttempts = 0
        state.idleTimeouts = 0
        if (data.type === AGENT_STREAM_DONE_EVENT) {
          // Error frames are followed by a done frame; let the
          // fresh-retry branch handle that case instead of marking the
          // stream complete here.
          if (!needsFreshRetry) state.terminalEventDetected = true

          return
        }
        if (data.type === 'turn-interrupted') {
          // Like the paired error frame, this is an attempt outcome. Wait for
          // the transport's retry decision before showing a final failure.
          interruptionFrame = data

          return
        }
        emit({ type: 'sse', data: parsed })
      }
    } catch {
      // ignore malformed event
    }
  }

  // Idle watchdog: on silence past the timeout, cancel the reader so the
  // blocked read() resolves and we reconnect below instead of hanging.
  let idleTimedOut = false
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  const armIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      idleTimedOut = true
      console.warn('[agent] chat stream idle past timeout; cancelling to reconnect', {
        streamId,
        sessionId,
        resumeFrom: state.resumeFrom,
      })
      reader.cancel(new Error('chat stream idle timeout')).catch(() => {})
    }, CHAT_STREAM_IDLE_TIMEOUT_MS)
  }

  try {
    // Armed before the first read (we're already past response headers,
    // and the backend heartbeats within ~15s) so a headers-sent-but-body-
    // never-arrives hang is caught too.
    armIdleTimer()
    armContentTimer()
    while (true) {
      const { value, done } = await reader.read()

      if (done) break
      armIdleTimer() // any bytes (incl. heartbeat) = alive, reset window
      const text = decoder.decode(value, { stream: true })

      buffer += text
      // A separator ends in a newline, so a chunk without one completes no event. Searching the
      // buffer on every chunk of a multi-megabyte image frame would block the main process.
      if (!text.includes('\n')) continue
      // SSE events separated by blank line.
      let match = /\r?\n\r?\n/.exec(buffer)

      while (match?.index !== undefined) {
        const raw = buffer.slice(0, match.index)

        buffer = buffer.slice(match.index + match[0].length)
        if (handleRawEvent(raw) === 'stop') {
          // Stop even if the server never sends a terminal frame. Cancellation
          // must not route this known credential failure into reconnect logic.
          void reader.cancel().catch(() => {
            // The credential failure has already been surfaced.
          })

          return { kind: 'stop' }
        }
        match = /\r?\n\r?\n/.exec(buffer)
      }
    }
    buffer += decoder.decode()
    if (buffer.trim() && handleRawEvent(buffer) === 'stop') return { kind: 'stop' }
  } finally {
    if (idleTimer) clearTimeout(idleTimer)
    if (contentTimer) clearTimeout(contentTimer)
    reader.releaseLock()
  }

  if (interruptionFrame && !needsFreshRetry) emit({ type: 'sse', data: interruptionFrame })

  return {
    kind: 'read',
    idleTimedOut,
    contentStalled,
    needsFreshRetry,
    retryForbidden,
    streamUnavailable,
    freshRetryReason,
    ...(needsFreshRetry && interruptionFrame ? { interruptionFrame } : {}),
  }
}
