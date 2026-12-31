// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isTurnRevoked } from '@/lib/agent/db'
import { OpenAbConnectionLostError } from '@/lib/claude-code-preview/openab-acp-errors'
import { RunHandoff } from '@/lib/lifecycle'

export const HANDED_OFF = Symbol('handed-off')
export const CONNECTION_LOST_TOOL_ERROR =
  'The connection to the agent dropped before this tool reported back. Its result could not be confirmed.'

/**
 * The runtime keeps an admitted turn running when its transport drops, and the
 * session observer reattaches and carries the rest as an autonomous run. Only
 * a prompt the runtime accepted has that owner; a drop during initialize,
 * session setup, or before admission stays an actionable failure.
 */
export function lostToReattach(error: unknown, signal: AbortSignal): boolean {
  return error instanceof OpenAbConnectionLostError && error.admitted && !signal.aborted
}

/**
 * The connection closed on a prompt it had written and nothing had accepted. The runtime can say
 * later whether it arrived; until then the person is told, as nothing shows the turn went on.
 */
export function lostUnanswered(
  error: unknown,
  signal: AbortSignal,
): error is OpenAbConnectionLostError {
  return (
    error instanceof OpenAbConnectionLostError &&
    !error.admitted &&
    Boolean(error.sentTo) &&
    !signal.aborted
  )
}

/** The connection went because whoever sent this turn lost the computer: it ends as stopped. */
export async function lostToRevocation(
  error: unknown,
  sessionId: string,
  turnKey: string,
): Promise<boolean> {
  return (
    error instanceof OpenAbConnectionLostError &&
    (await isTurnRevoked(sessionId, turnKey).catch(() => false))
  )
}

/** A prompt withheld because its sender lost the computer ends the run as a Stop does. */
export async function stopWhenRevoked<T extends { unsent?: true }>(
  result: T,
  run: AbortController,
  sessionId: string,
  turnKey: string,
): Promise<T> {
  if (result.unsent && !run.signal.aborted && (await isTurnRevoked(sessionId, turnKey))) run.abort()

  return result
}

/** Settles only when a draining replica lets go of the turn; a user stop still cancels it. */
export function handedOff(signal: AbortSignal): Promise<typeof HANDED_OFF> {
  return new Promise((resolve) => {
    const settle = () => {
      if (signal.reason instanceof RunHandoff) resolve(HANDED_OFF)
    }

    if (signal.aborted) settle()
    else signal.addEventListener('abort', settle, { once: true })
  })
}
