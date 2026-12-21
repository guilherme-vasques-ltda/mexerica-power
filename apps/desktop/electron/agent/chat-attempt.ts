// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { DESKTOP_UI_CATALOG } from '../../shared/mexerica/chat-ui-catalog.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version'
import { backendFailure, tagRequest } from '../fetch-error.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import { catalogDevelopment } from '../mexerica/mcp-catalog.ts'

import {
  CHAT_STREAM_FIRST_BYTE_MAX_ATTEMPTS,
  effectiveFirstByteTimeout,
  traceStream,
} from './chat-shared'
import { formatAgentLocalError } from './stream-errors'

import type { SignedIn } from '../account-request.ts'
import type { ChatStreamCtx, StartChatArgs } from './chat-shared'

/**
 * Issue one chat POST and wait for response headers under the first-byte
 * deadline. Returns the Response, or null when a terminal error was already
 * emitted (the caller must stop). Transport failures throw so the caller's
 * reconnect handling takes over.
 */
export async function postChatAttempt(
  ctx: ChatStreamCtx,
  args: StartChatArgs,
  account: SignedIn,
  attemptAc: AbortController,
  shouldResume: boolean,
): Promise<Response | null> {
  const { streamId, sessionId, teamId, explicitResume, state } = ctx
  const {
    messages,
    locale,
    url,
    kubeContext,
    canvasContext,
    continueAfterInterruption,
    resumeReason,
  } = args
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    authorization: `Bearer ${account.token}`,
    accept: 'text/event-stream',
    'accept-encoding': 'identity',
    [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
    'x-mexerica-device-id': readDeviceIdentity().deviceId,
    'x-nuphos-device-id': readDeviceIdentity().deviceId,
  }

  if (locale) headers['x-atlas-locale'] = locale
  if (url) headers['x-atlas-url'] = url
  if (kubeContext) headers['x-atlas-kube-context'] = kubeContext
  if (canvasContext) headers['x-atlas-canvas'] = canvasContext
  if (!shouldResume && !args.computerWait && args.responsesAttachments) {
    const { version, receipt, turnId } = args.responsesAttachments

    headers['x-mexerica-responses-attachments'] = JSON.stringify({ version, receipt, turnId })
  }
  if (!shouldResume && catalogDevelopment(account.api)) headers['x-mexerica-mcp-approval'] = '1'
  const requestId = tagRequest(headers)

  let firstByteTimedOut = false
  const effectiveTimeout = effectiveFirstByteTimeout(state.firstByteTimeouts)
  const firstByteTimer = setTimeout(() => {
    firstByteTimedOut = true
    attemptAc.abort()
  }, effectiveTimeout)
  let res: Response
  const attemptStartedAt = Date.now()

  // `messages` is already the current turn's tail (the preload windows it,
  // see transcript-window.ts). A 409 rejection that carried the server's
  // stored count claims that count as the prefix instead, so the store's truth
  // wins over the local arithmetic.
  const baseIndex = state.rebaseBaseIndex ?? args.baseIndex

  traceStream(
    'post_attempt',
    { streamId, sessionId },
    {
      resume_from: state.resumeFrom,
      should_resume: shouldResume,
      reconnect_attempts: state.reconnectAttempts,
      first_byte_timeouts: state.firstByteTimeouts,
      idle_timeouts: state.idleTimeouts,
      fresh_retry_attempts: state.freshRetryAttempts,
      message_count: messages.length,
      base_index: baseIndex ?? 0,
    },
  )
  const path = args.computerWait
    ? `/agent/conversations/${encodeURIComponent(sessionId)}/computer-waits`
    : '/agent/chat'

  try {
    res = await fetch(`${account.api}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        id: sessionId,
        teamId,
        messages,
        baseIndex: baseIndex && baseIndex > 0 ? baseIndex : undefined,
        streamId,
        resume: shouldResume,
        resumeFrom: state.resumeFrom,
        credentialAccess: args.credentialAccess,
        permissionMode: args.permissionMode,
        agentRuntime: args.agentRuntime,
        runtimeId: args.runtimeId,
        initialSessionConfig: args.initialSessionConfig,
        workspace: args.workspace,
        mexericaProjectId: args.mexericaProjectId,
        mexericaProjectGroupId: args.mexericaProjectGroupId,
        // Resolved by the server when this turn is admitted; a resume admits nothing.
        decisionReplyTo: shouldResume ? undefined : args.decisionReplyTo,
        // The same intent on every retry, so the server holds the send once (MEP-796).
        computerWait: shouldResume ? undefined : args.computerWait,
        offlineComputerPolicy:
          shouldResume || args.computerWait ? undefined : args.offlineComputerPolicy,
        // A busy session queues the message on the server (202); a refusal
        // mid-start puts it back at the head of that queue (message_queued).
        clientCapabilities: {
          localTools: true,
          serverQueue: true,
          chartTypes: ['area', 'bar', 'line', 'pie', 'donut'],
          uiCatalog: [...DESKTOP_UI_CATALOG],
          // The card of a paused turn, with Continue, Reassign and Cancel (MEP-1574).
          turnPause: true,
        },
        // Only the very first POST of an auto-resumed run carries the
        // nudge; subsequent reconnects within that same run are
        // transport-level resumes against an already-running agent loop
        // and must not re-inject the system message.
        continueAfterInterruption:
          continueAfterInterruption && state.resumeFrom === 0 && !state.continuationAccepted
            ? true
            : undefined,
        resumeReason:
          resumeReason && state.resumeFrom === 0 && !state.continuationAccepted
            ? resumeReason
            : undefined,
      }),
      signal: attemptAc.signal,
    })
  } catch (fetchErr) {
    if (!firstByteTimedOut || ctx.signal.aborted) {
      traceStream(
        'post_failed',
        { streamId, sessionId },
        {
          request_id: requestId,
          aborted: ctx.signal.aborted,
          elapsed_ms: Date.now() - attemptStartedAt,
        },
        'warn',
      )
      throw backendFailure(fetchErr, path, requestId)
    }
    state.firstByteTimeouts += 1
    traceStream(
      'first_byte_timeout',
      { streamId, sessionId },
      {
        attempt: state.firstByteTimeouts,
        timeout_ms: effectiveTimeout,
        resume_from: state.resumeFrom,
      },
      'warn',
    )
    if (state.firstByteTimeouts > CHAT_STREAM_FIRST_BYTE_MAX_ATTEMPTS) {
      traceStream(
        'first_byte_timeout_exhausted',
        { streamId, sessionId },
        {
          attempts: state.firstByteTimeouts,
        },
        'warn',
      )
      if (await recoverHeldReceipt(ctx, args, account)) return null
      ctx.emit({
        type: 'error',
        error: formatAgentLocalError(
          `Agent chat request got no response headers within ${String(effectiveTimeout)}ms on ${String(state.firstByteTimeouts)} consecutive attempts.`,
          {
            phase: 'first_byte_timeout_exhausted',
            streamId,
            sessionId,
            teamId,
            resumeFrom: state.resumeFrom,
            reconnectAttempts: state.reconnectAttempts,
            freshRetryAttempts: state.freshRetryAttempts,
            explicitResume,
            shouldResume,
          },
        ),
      })

      return null
    }
    console.warn('[agent] chat request got no response headers; retrying', {
      streamId,
      sessionId,
      resumeFrom: state.resumeFrom,
      attempt: state.firstByteTimeouts,
    })
    throw new Error('Chat request received no response headers before the first-byte deadline', {
      cause: fetchErr,
    })
  } finally {
    clearTimeout(firstByteTimer)
  }
  state.firstByteTimeouts = 0
  traceStream(
    'response_headers',
    { streamId, sessionId },
    {
      status: res.status,
      ok: res.ok,
      ttfb_ms: Date.now() - attemptStartedAt,
      resume_from: state.resumeFrom,
    },
  )

  return res
}

/** A lost HTTP reply can still be an accepted hold. Read back the same intent. */
export async function recoverHeldReceipt(
  ctx: ChatStreamCtx,
  args: StartChatArgs,
  account: SignedIn,
) {
  const intent = args.computerWait?.intentId

  if (!intent || ctx.signal.aborted) return false
  const session = encodeURIComponent(ctx.sessionId)
  const query = new URLSearchParams(ctx.teamId ? { teamId: ctx.teamId } : {})
  const receipt = await fetch(
    `${account.api}/agent/conversations/${session}/computer-waits/by-intent/${encodeURIComponent(intent)}?${query}`,
    {
      headers: { authorization: `Bearer ${account.token}` },
      signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(5_000)]),
    },
  )
    .then(async (response) =>
      response.ok ? ((await response.json()) as Record<string, unknown>) : null,
    )
    .catch(() => null)

  const message = args.messages.at(-1) as { id?: unknown } | undefined

  if (
    ctx.signal.aborted ||
    !receipt ||
    receipt.intentId !== intent ||
    typeof receipt.waitId !== 'string' ||
    receipt.messageId !== message?.id
  )
    return false
  ctx.emit({ type: 'queued' })

  return true
}
