// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'

import {
  OpenAbRpcError,
  runtimeUsageExhaustedMessage,
  isRuntimeAuthRequired,
  RUNTIME_AUTH_REQUIRED_MESSAGE,
  subscriptionInactive,
} from './acp-refusal-notice'

import type { AcpAdapterError } from './acp-refusal-notice'

export * from './acp-refusal-notice'

/** The sign-in itself was refused. A lapsed plan is not that: the same sign-in works once renewed. */
export function isSignInRefused(error: unknown): boolean {
  return (
    error instanceof OpenAbRpcError && isRuntimeAuthRequired(error) && !subscriptionInactive(error)
  )
}

/** The runtime transport closed under in-flight calls, with the close reason when one was given. */
export class OpenAbConnectionLostError extends Error {
  /**
   * `admitted`: the runtime had accepted this prompt, so the turn outlives the transport.
   * `sentTo`: the runtime process it was written to, when that can tell whether it arrived.
   */
  constructor(
    readonly reason = '',
    readonly admitted = false,
    readonly sentTo?: string,
  ) {
    super(reason ? `OpenAB ACP connection closed: ${reason}` : 'OpenAB ACP connection closed')
    this.name = 'OpenAbConnectionLostError'
  }

  get userMessage(): string {
    const detail = this.reason ? `: ${this.reason}` : ''

    return `Lost the connection to the agent runtime${detail}.`
  }
}

type SocketFailureEvent = { code?: number; message?: string; reason?: string }
type PendingSessionCall = {
  reject: (error: Error) => void
  sessionId?: string
  timer: ReturnType<typeof setTimeout>
}
type SessionSocket = { send: (data: string) => void }

export function isSessionOutputSinkUnavailable(error: unknown) {
  if (error instanceof OpenAbRpcError && error.kind) return error.kind === 'output_sink_unavailable'

  return error instanceof Error && error.message.includes(SESSION_OUTPUT_SINK_UNAVAILABLE)
}

export const SESSION_OUTPUT_SINK_UNAVAILABLE = 'ACP session output sink is unavailable'

/** The runtime cannot take the turn (offline, signed out, disabled, gone), not a busy conversation. */
const RUNTIME_UNAVAILABLE =
  /(?:^|_)runtime_(?:offline|unreachable|unavailable|login_required|disabled|not_found)$/u

/** Why an agent could not take a turn, when the cause was the agent itself; `other` when it was not. */
export type TurnFailureCause = 'usage_limit' | 'auth' | 'offline' | 'other'

export function turnFailureCause(error: unknown): TurnFailureCause {
  if (runtimeUsageExhaustedMessage(error)) return 'usage_limit'
  if (isRuntimeAuthRequired(error)) return 'auth'
  if (!(error instanceof AppError) || !RUNTIME_UNAVAILABLE.test(error.code)) return 'other'

  return error.code.endsWith('login_required') ? 'auth' : 'offline'
}

/** The sentence for a runtime that cannot bill a turn — signed out or out of usage — or undefined. */
export function runtimeProductStateMessage(error: unknown): string | undefined {
  return isRuntimeAuthRequired(error)
    ? RUNTIME_AUTH_REQUIRED_MESSAGE
    : runtimeUsageExhaustedMessage(error)
}

export function cancelSession(
  socket: SessionSocket,
  sessionId: string,
  stopBackground = false,
): boolean {
  try {
    socket.send(
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'session/cancel',
        params: {
          sessionId,
          ...(stopBackground ? { _meta: { 'dev.openab/stopBackground': true } } : {}),
        },
      }),
    )

    return true
  } catch {
    // The prompt remains pending until the socket disconnect or its deadline;
    // neither path may be replaced with a synthetic successful cancellation.
    return false
  }
}

export function connectionFailureMessage(event: SocketFailureEvent): string {
  const detail =
    (typeof event.reason === 'string' && event.reason) ||
    (typeof event.message === 'string' && event.message) ||
    ''
  const safeDetail = detail.replaceAll(/\s+/gu, ' ').trim().slice(0, 200)
  const closeCode = typeof event.code === 'number' ? `close code ${String(event.code)}` : ''
  const context = [closeCode, safeDetail].filter(Boolean).join(': ')
  const suffix = context ? ` (${context})` : ''

  return `Failed to connect to OpenAB ACP endpoint${suffix}`
}

/** Resolve or reject a pending JSON-RPC call from its response frame. */
export function settlePendingCall(
  pending: PendingSessionCall & {
    resolve: (value: Record<string, unknown>) => void
    onTextDelta?: (text: string) => void
  },
  message: Record<string, unknown>,
  cancelledSessions?: Set<string>,
): void {
  clearTimeout(pending.timer)
  const error = message.error

  if (error && typeof error === 'object') {
    const detail = error as Record<string, unknown>

    const data = detail.data as
      (Partial<AcpAdapterError> & { kind?: unknown; reason?: unknown }) | null | undefined
    const rejection = new OpenAbRpcError(
      typeof detail.message === 'string' ? detail.message : 'OpenAB ACP error',
      typeof detail.code === 'number' ? detail.code : undefined,
      typeof data?.code === 'number' && typeof data.message === 'string'
        ? { code: data.code, message: data.message }
        : undefined,
      typeof data?.kind === 'string' ? data.kind : undefined,
      typeof data?.reason === 'string' ? data.reason : undefined,
    )

    // Fence late cancellation output before the caller's catch can run.
    // A busy rejection must leave the other live prompt's observer intact.
    if (
      pending.sessionId &&
      pending.onTextDelta &&
      !isSessionOutputSinkUnavailable(rejection) &&
      detail.code !== -32001
    ) {
      cancelledSessions?.add(pending.sessionId)
    }
    pending.reject(rejection)

    return
  }
  const result = message.result

  pending.resolve(result && typeof result === 'object' ? (result as Record<string, unknown>) : {})
}
