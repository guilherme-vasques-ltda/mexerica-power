// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  streamErrorContext,
  CHAT_INITIAL_GATEWAY_RETRY_BASE_MS,
  CHAT_INITIAL_GATEWAY_RETRY_MAX_ATTEMPTS,
  CHAT_INITIAL_GATEWAY_RETRY_MAX_MS,
  traceStream,
} from './chat-shared.ts'
import {
  abortableSleep,
  agentHttpProductEvent,
  formatAgentHttpError,
  isAgentGatewayStatus,
  readAgentHttpError,
} from './stream-errors.ts'
import { storedMessageCountFromDetails } from './transcript-window.ts'

import type { ChatStreamCtx } from './chat-shared'
import type { AgentHttpErrorPayload } from './stream-errors'

// The tail did not line up with the stored transcript: retry it once claiming
// the server's stored count as baseIndex. The backend omits the count only
// when it has no conversation at all, so a missing count means 0 stored.
function rebaseOntoStoredCount(ctx: ChatStreamCtx, httpError: AgentHttpErrorPayload): boolean {
  const { streamId, sessionId, state } = ctx
  const storedCount = storedMessageCountFromDetails(httpError.details) ?? 0

  if (state.rebaseBaseIndex !== undefined) return false
  state.rebaseBaseIndex = storedCount
  traceStream(
    'transcript_rebase',
    { streamId, sessionId },
    { status: httpError.status, code: httpError.code, stored_message_count: storedCount },
    'warn',
  )
  console.warn('[agent] transcript window rejected; rebasing onto the stored count', {
    streamId,
    sessionId,
    storedCount,
  })

  return true
}

function isMissingResumeTarget(status: number, code: string | undefined): boolean {
  return (
    (status === 409 && code === 'stream_not_resumable') || (status === 404 && code === 'not_found')
  )
}

/** Handle a non-OK chat POST response: 'retry' re-enters the loop, 'stop' ends the turn. */
export async function handleChatHttpFailure(
  ctx: ChatStreamCtx,
  res: Response,
  shouldResume: boolean,
): Promise<'retry' | 'stop'> {
  const { streamId, sessionId, state, emit } = ctx
  const httpError = await readAgentHttpError(res)

  if (ctx.signal.aborted) return 'stop'
  if (httpError.code === 'box_unavailable') {
    emit({ type: 'error', error: httpError.message })

    return 'stop'
  }
  // Mexerica (MEP-1539): nothing was stored, so the text goes back to the message box.
  if (
    !shouldResume &&
    res.status === 409 &&
    (httpError.code === 'model_unavailable' || httpError.code === 'topic_runtime_outdated')
  ) {
    const reason = httpError.code === 'model_unavailable' ? 'model' : 'update'

    emit({ type: 'topic-send-refused', reason, message: httpError.message })

    return 'stop'
  }
  const errorContext = {
    ...streamErrorContext(ctx, 'http_response', shouldResume),
    initialGatewayRetryAttempts: state.initialGatewayRetryAttempts,
  }
  const productEvent = agentHttpProductEvent(httpError)

  if (productEvent) {
    const busy = !shouldResume && productEvent.type === 'runtime-not-ready' && !productEvent.memory

    emit(busy && (await ctx.keepRefused?.('busy')) ? { type: 'kept' } : productEvent)

    return 'stop'
  }

  if (shouldResume && isMissingResumeTarget(res.status, httpError.code)) {
    emit({ type: 'chat-unconfirmed' })

    return 'stop'
  }
  if (
    !shouldResume &&
    res.status === 409 &&
    httpError.code === 'transcript_out_of_sync' &&
    rebaseOntoStoredCount(ctx, httpError)
  ) {
    state.forceFreshStart = true

    return 'retry'
  }
  // Mexerica: a server that is stopping stored nothing, so only a new send reaches the next one.
  if (
    !shouldResume &&
    httpError.code === 'server_draining' &&
    (await ctx.keepRefused?.('draining'))
  ) {
    emit({ type: 'kept' })

    return 'stop'
  }
  if (state.reconnectAttempts === 0 && isAgentGatewayStatus(httpError.status)) {
    state.initialGatewayRetryAttempts += 1
    traceStream(
      'initial_gateway_retry',
      { streamId, sessionId },
      {
        status: httpError.status,
        attempt: state.initialGatewayRetryAttempts,
      },
      'warn',
    )
    if (state.initialGatewayRetryAttempts > CHAT_INITIAL_GATEWAY_RETRY_MAX_ATTEMPTS) {
      emit({ type: 'chat-unconfirmed' })

      return 'stop'
    }
    const delay = Math.min(
      CHAT_INITIAL_GATEWAY_RETRY_MAX_MS,
      CHAT_INITIAL_GATEWAY_RETRY_BASE_MS * 2 ** (state.initialGatewayRetryAttempts - 1),
    )

    console.warn('[agent] initial chat request hit gateway error; retrying', {
      streamId,
      sessionId,
      status: httpError.status,
      statusText: httpError.statusText,
      code: httpError.code,
      requestId: httpError.requestId,
      attempt: state.initialGatewayRetryAttempts,
      delay,
    })
    try {
      await abortableSleep(delay, ctx.signal)
    } catch {
      state.aborted = true
      emit({ type: 'aborted' })

      return 'stop'
    }

    return 'retry'
  }
  if (shouldResume || res.status >= 500 || res.status === 408) {
    emit({ type: 'chat-unconfirmed' })

    return 'stop'
  }
  emit({ type: 'error', error: formatAgentHttpError(httpError, errorContext) })

  return 'stop'
}
