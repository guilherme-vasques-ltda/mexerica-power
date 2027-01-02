// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica hooks */
import { turnedAway } from '../../shared/mexerica/page-access.ts'
import { followsExistingChat } from '../agent-stream-retry.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import { t } from '../main/i18n.ts'
import { rememberConversationFolder } from '../mexerica/checkpoints/electron.ts'
import { attachmentScope } from '../mexerica/draft-scope'
import { agentHere, engineHold } from '../mexerica/engine-hold.ts'
import { keepUnsentMessage } from '../mexerica/keep-unsent.ts'
import { beginWorkspaceTurn } from '../project-workspaces/turns.ts'

import { postChatAttempt, recoverHeldReceipt } from './chat-attempt'
import { handleChatHttpFailure } from './chat-http-failure'
import { resolveStreamOutcome } from './chat-outcome'
import { consumeChatStream } from './chat-read'
import {
  streamErrorContext,
  CHAT_STREAM_CONNECT_STALL_BEACON_MS,
  CHAT_STREAM_RECONNECT_BASE_MS,
  CHAT_STREAM_RECONNECT_MAX_ATTEMPTS,
  CHAT_STREAM_RECONNECT_MAX_MS,
  createChatStreamState,
  reportFailure,
  traceStream,
} from './chat-shared'
import { agentAccount, teamIdFromUrl } from './http'
import { logLocalTool } from './local-exec'
import { broadcast } from './notify'
import { abortableSleep, formatAgentLocalError, queuedNotice } from './stream-errors'

import type { ChatStreamCtx, StartChatArgs } from './chat-shared'

/** Tries without any answer before this device keeps the message (MEP-725). */
const UNANSWERED_ATTEMPTS = 3

export const activeStreams = new Map<string, AbortController>()

/** `hear` takes the events of a turn that no window shows, in place of the windows. */
export async function startChat(
  args: StartChatArgs,
  hear?: (event: unknown) => void,
): Promise<void> {
  const { streamId, sessionId, messages, continueAfterInterruption, resumeReason } = args
  const teamId = args.teamId ?? teamIdFromUrl(args.url)

  const explicitResume = args.resume === true

  // Paired with the renderer's `agent_resume_dispatched`: if that fires and
  // this does not, the IPC hop swallowed the turn (the #616 failure mode) and
  // no amount of server-side digging will show it.
  traceStream(
    'start_chat_entered',
    { streamId, sessionId },
    {
      resume_from: args.resumeFrom ?? 0,
      explicit_resume: args.resume === true,
      continue_after_interruption: Boolean(continueAfterInterruption),
      resume_reason: resumeReason ?? null,
      message_count: messages.length,
    },
  )

  const ac = new AbortController()
  const previous = activeStreams.get(streamId)

  activeStreams.set(streamId, ac)
  previous?.abort()
  const emit = (event: unknown) => {
    if (activeStreams.get(streamId) !== ac) return
    if (hear) hear(event)
    else broadcast('agent:event', { streamId, event })
  }
  const state = createChatStreamState(Math.max(0, Math.floor(args.resumeFrom ?? 0)))
  let firstFrameSeen = false
  let connectStallReported = false
  const turnStartedAtMs = Date.now()
  // Fresh turns only: a mid-turn re-attach (resumeFrom > 0) can legitimately
  // sit frameless past the window while a long tool runs between frames.
  const connectStallTimer =
    state.resumeFrom === 0
      ? setTimeout(() => {
          connectStallReported = true
          reportFailure(streamId, {
            sessionId,
            phase: 'connect_stalled',
            message: `Agent chat turn still had no SSE frame ${String(CHAT_STREAM_CONNECT_STALL_BEACON_MS)}ms after send; transport is stalled or blackholed.`,
            detail: {
              reconnectAttempts: state.reconnectAttempts,
              firstByteTimeouts: state.firstByteTimeouts,
              explicitResume,
            },
          })
        }, CHAT_STREAM_CONNECT_STALL_BEACON_MS)
      : undefined
  const noteFirstFrame = () => {
    if (firstFrameSeen) return
    firstFrameSeen = true
    traceStream(
      'first_frame',
      { streamId, sessionId },
      {
        elapsed_ms: Date.now() - turnStartedAtMs,
        reconnect_attempts: state.reconnectAttempts,
        first_byte_timeouts: state.firstByteTimeouts,
      },
    )
    if (connectStallTimer) clearTimeout(connectStallTimer)
    if (connectStallReported) {
      reportFailure(streamId, {
        sessionId,
        phase: 'connect_stalled_recovered',
        message: `Agent chat turn got its first SSE frame ${String(Date.now() - turnStartedAtMs)}ms after send (stall self-recovered).`,
      })
    }
  }
  const ctx: ChatStreamCtx = {
    streamId,
    sessionId,
    teamId,
    explicitResume,
    signal: ac.signal,
    emit,
    noteFirstFrame,
    state,
  }

  let releaseWorkspace: (() => void) | undefined
  let releaseEngine: (() => void) | undefined

  try {
    const account = await agentAccount().catch(() => null)

    if (ac.signal.aborted || account?.signal.aborted) {
      // eslint-disable-next-line require-atomic-updates -- one writer per turn; ChatStreamState is deliberately shared across awaits
      state.aborted = true
      emit({ type: 'aborted' })

      return
    }
    if (!account || (args.attachmentScope && attachmentScope(account) !== args.attachmentScope)) {
      emit({ type: 'error', error: 'Not signed in' })

      return
    }
    if (args.responsesAttachments && (args.computerWait || args.attachmentScope)) {
      emit({ type: 'error', error: t('Could not send the message') })

      return
    }
    // The turn runs as this account; a sign-out or another account ends it.
    account.signal.addEventListener('abort', () => ac.abort(), { once: true, signal: ac.signal })
    try {
      releaseWorkspace = await beginWorkspaceTurn({
        account,
        teamId,
        sessionId,
        runtimeId: args.runtimeId,
        path: args.workspace?.path,
      })
      rememberConversationFolder(args.workspace?.path)
    } catch {
      emit({
        type: 'error',
        error: t('This worktree is unavailable. Open a new conversation in a worktree.'),
      })

      return
    }
    ctx.keepRefused = (why) => keepUnsentMessage(account, args, teamId, why)
    if (!explicitResume) {
      const agent = agentHere(args.runtimeId, readDeviceIdentity().deviceId)

      // Its program is being updated: this device keeps the message and sends it at the end.
      if (engineHold.updating(agent) && (await ctx.keepRefused('busy'))) {
        emit({ type: 'kept' })

        return
      }
      releaseEngine = await engineHold.send(agent, ac.signal)
      if (ac.signal.aborted) {
        emit({ type: 'aborted' })

        return
      }
    }
    let attempted = false
    let answered = false

    while (!state.completedSuccessfully && !state.aborted) {
      logLocalTool('posting chat', {
        sessionId,
        streamId,
        resumeFrom: state.resumeFrom,
        reconnectAttempts: state.reconnectAttempts,
      })

      const attemptAc = new AbortController()
      const propagateUserAbort = () => attemptAc.abort()

      ac.signal.addEventListener('abort', propagateUserAbort, { once: true })

      try {
        if (ac.signal.aborted) return
        const shouldResume =
          !args.computerWait &&
          ((attempted && Boolean(args.responsesAttachments)) ||
            followsExistingChat({
              explicitResume,
              attempted,
              resumeFrom: state.resumeFrom,
              rejectedBeforeAdmission: state.forceFreshStart,
            }))

        state.forceFreshStart = false
        attempted = true
        const res = await postChatAttempt(ctx, args, account, attemptAc, shouldResume)

        if (!res || ac.signal.aborted) return
        answered = true
        if (res.status === 202) {
          emit({ type: 'queued', ...(await queuedNotice(res)) })

          return
        }
        if (!res.ok) {
          if ((await handleChatHttpFailure(ctx, res, shouldResume)) === 'stop') return
          continue
        }
        // eslint-disable-next-line require-atomic-updates -- one writer per turn; ChatStreamState is deliberately shared across awaits
        state.initialGatewayRetryAttempts = 0
        const read = await consumeChatStream(ctx, res, shouldResume)

        if (read.kind === 'stop') return
        const outcome = await resolveStreamOutcome(
          ctx,
          read,
          shouldResume,
          turnStartedAtMs,
          firstFrameSeen,
        )

        if (outcome === 'stop') return
      } catch (e) {
        if ((e as { name?: string }).name === 'AbortError') {
          // eslint-disable-next-line require-atomic-updates -- one writer per turn; ChatStreamState is deliberately shared across awaits
          state.aborted = true
          emit({ type: 'aborted' })
          break
        }
        state.reconnectAttempts += 1
        // Mexerica (MEP-725): no answer at all, so this device keeps the message and sends it
        // again by itself, with the same id, until the server says it has it. A web page turned
        // away at its own address keeps it at once: trying again there changes nothing.
        const away = turnedAway(e) && !firstFrameSeen
        const refused = away && !answered && state.reconnectAttempts === 1

        if (
          (away || (!answered && state.reconnectAttempts >= UNANSWERED_ATTEMPTS)) &&
          (await keepUnsentMessage(account, args, teamId, refused ? 'turned-away' : 'unanswered'))
        ) {
          emit({ type: 'kept' })

          return
        }
        traceStream(
          'reconnect',
          { streamId, sessionId },
          {
            attempt: state.reconnectAttempts,
            error: e instanceof Error ? e.message : String(e),
            resume_from: state.resumeFrom,
          },
          'warn',
        )
        if (state.reconnectAttempts > CHAT_STREAM_RECONNECT_MAX_ATTEMPTS) {
          if (await recoverHeldReceipt(ctx, args, account)) return
          if (!args.computerWait) {
            emit({ type: 'chat-unconfirmed' })
            break
          }
          const rawMessage = e instanceof Error ? e.message : String(e)
          const msg = rawMessage.includes('context=')
            ? rawMessage
            : formatAgentLocalError(
                rawMessage,
                streamErrorContext(ctx, 'reconnect_exhausted', !state.forceFreshStart),
              )

          emit({ type: 'error', error: msg })
          break
        }
        const delay = Math.min(
          CHAT_STREAM_RECONNECT_MAX_MS,
          CHAT_STREAM_RECONNECT_BASE_MS * 2 ** (state.reconnectAttempts - 1),
        )

        console.warn('[agent] chat stream disconnected; reconnecting', {
          streamId,
          sessionId,
          resumeFrom: state.resumeFrom,
          reconnectAttempts: state.reconnectAttempts,
          delay,
          error: e instanceof Error ? e.message : String(e),
        })
        await abortableSleep(delay, ac.signal)
      } finally {
        ac.signal.removeEventListener('abort', propagateUserAbort)
      }
    }
  } catch (e) {
    if ((e as { name?: string }).name === 'AbortError') {
      emit({ type: 'aborted' })
    } else {
      const rawMessage = e instanceof Error ? e.message : String(e)
      const msg = rawMessage.includes('context=')
        ? rawMessage
        : formatAgentLocalError(rawMessage, streamErrorContext(ctx, 'outer_start_chat_exception'))

      emit({ type: 'error', error: msg })
    }
  } finally {
    releaseWorkspace?.()
    releaseEngine?.()
    if (connectStallTimer) clearTimeout(connectStallTimer)
    if (activeStreams.get(streamId) === ac) {
      emit({ type: 'end' })
      activeStreams.delete(streamId)
    }
  }
}
