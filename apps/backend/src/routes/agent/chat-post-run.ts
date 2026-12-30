// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; chartTypes adds its line */
import { agentConversations } from '@/lib/agent/db'
import { keepFirstSessionPick } from '@/lib/agent/db/conversations-runtime'
import { trackAgentProducer } from '@/lib/agent/producer-drain'
import { recordRuntimeTurnUsage } from '@/lib/agent/turn-usage-record'
import { noteLostTurn } from '@/lib/agent/undelivered-send'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { offeredSessionConfig } from '@/lib/claude-code-preview/session-config-catalog'
import { queuedTurnEnded } from '@/mexerica/computer-wait/delivery'
import { clearMemberLifecycleOnMessage } from '@/mexerica/conversation-lifecycle/store'
import { placeNewTask } from '@/mexerica/projects/conversation'
import { chatTurnOrReaction } from '@/mexerica/reactions/social-turn'
import { assertFolderSeparate } from '@/mexerica/reserved-bots/folders'
import { mirrorAppTurnToDiscord } from '@/routes/discord/turn'

import { isFirstTurn } from './chat-permission-mode'
import { beginSlackBoundTurnDelivery } from './chat-slack-bound'
import { decisionReplyOf } from './decision-reply'
import {
  appendAgentRunDone,
  appendAgentRunError,
  appendAgentRunPhase,
  finishAgentRun,
} from './run-frames'
import { attachAgentRunFrameSink } from './run-registry'
import { topicSendMayGo } from './topic-held-send'
import { traceAgentChatError, traceAgentChatRefusal } from './trace'
import { persistAcceptedConversationTurn } from './transcript'
import { restoreArchivedSession } from './turn-unarchive'

import type { SlackMirrorPayload } from './chat-slack-bound'
import type { AgentRunFrameSink } from './run-registry'
import type { AgentChatBody, AgentRun, InternalChatCtx } from './types'
import type { AgentCredentialAccess } from '@/lib/agent/db'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { SpanLike } from '@/lib/agent/tracing'
import type { ConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'
import type { ScheduledSend } from '@/mexerica/quota-schedule/worker'
import type { SlackAgentThread } from '@/lib/slack/agent-bot'
import type { UIMessage } from 'ai'

export type SlackBoundTurn = {
  thread: SlackAgentThread
  runOwnerUserId: string
  userName: string
  /** Null for continuations and duplicate retries — reply mirroring only. */
  mirror: SlackMirrorPayload | null
}

type AcceptedTurn = {
  body: AgentChatBody
  teamId: string | undefined
  messages: UIMessage[]
  firstMessage: string
  locale: string
  credentialAccess: AgentCredentialAccess | undefined
  chatRuntime: ConversationChatRuntime
}

/** Store the app's user turn: the conversation shell, the message, the transcript. */
export function persistAppTurn(userId: string, turn: AcceptedTurn) {
  return persistAcceptedConversationTurn({
    sessionId: turn.body.id,
    userId,
    teamId: turn.teamId,
    messages: turn.messages,
    firstMessage: turn.firstMessage,
    locale: turn.locale,
    credentialAccess: turn.credentialAccess,
    source: 'app',
    agentRuntime: turn.chatRuntime.runtime,
    runtimeId: turn.chatRuntime.runtimeId,
    runtimeLabel: turn.chatRuntime.runtimeLabel,
  })
}

export function launchAcceptedChatTurn(args: {
  run: AgentRun
  chatCtx: InternalChatCtx
  chatSpan: SpanLike
  body: AgentChatBody
  teamId: string | undefined
  messages: UIMessage[]
  firstMessage: string
  locale: string
  credentialAccess: AgentCredentialAccess | undefined
  credentialAccessRequested: boolean
  /** Session claim held for every Claude Code or Slack-bound turn. */
  releaseClaim: (() => void) | null
  slack: SlackBoundTurn | null
  chatRuntime: ConversationChatRuntime
  /** The message this turn runs, and whether it was sent just now (see PreviewChatTurnArgs). */
  queued?: PendingUserMessage
  direct?: boolean
  scheduled?: ScheduledSend
  /** A new conversation's turn, already stored by the route before the run was accepted. */
  storedTurn?: { isNew: boolean } | null
  onPersisted?: () => Promise<void>
  /** Mexerica (MEP-1539): a topic with a chosen model, checked before this send is stored. */
  topic?: AgentConversation
}): void {
  const { run, chatCtx, chatSpan, body, teamId, messages, slack, chatRuntime } = args
  const sessionId = body.id

  const attachFrameSink = (target: AgentRun, sink: AgentRunFrameSink) => {
    attachAgentRunFrameSink(target, sink, 'agent.chat.frame_sink.error', {
      request_id: chatCtx.requestId,
      session_id: sessionId,
      stream_id: target.streamId,
    })
  }

  void trackAgentProducer(async () => {
    const held = args.queued?.computerWait ?? args.scheduled
    const slackDeliveryPromise =
      slack && !held
        ? beginSlackBoundTurnDelivery({
            thread: slack.thread,
            userId: slack.runOwnerUserId,
            userName: slack.userName,
            streamId: chatCtx.streamId,
            mirror: slack.mirror,
            attach: (sink) => {
              attachFrameSink(run, sink)
            },
          })
        : Promise.resolve(null)

    let slackDelivery: Awaited<typeof slackDeliveryPromise> = null
    let discordSink: Awaited<ReturnType<typeof mirrorAppTurnToDiscord>> = null
    let pumpError: unknown

    try {
      // The finally below still releases the claim.
      if (args.topic && !(await topicSendMayGo(run, args.topic))) {
        chatSpan.end()
        finishAgentRun(run)

        return
      }
      appendAgentRunPhase(run, 'saving-turn')
      if (!args.scheduled) {
        void restoreArchivedSession(sessionId, { source: 'turn', userId: chatCtx.userId })
        void clearMemberLifecycleOnMessage(sessionId, chatCtx.userId)
      }
      const persisted =
        args.storedTurn !== undefined
          ? Promise.resolve(args.storedTurn)
          : held
            ? Promise.resolve(null)
            : persistAppTurn(run.userId, args)
      const isNewConversationPromise = persisted
        .then(async (acceptedTurn) => {
          if (acceptedTurn) await args.onPersisted?.()

          return acceptedTurn?.isNew ?? false
        })
        .catch((err: unknown) => {
          traceAgentChatError('agent.chat.accepted_turn_persist.error', err, run.trace, {
            credential_access_requested: args.credentialAccessRequested,
            message_count: messages.length,
          })
          throw err
        })

      if (!teamId) throw new Error('An agent conversation is missing its Team scope.')
      // Settings picked before the conversation existed: keep only what the
      // runtime offers, so session creation never meets a value it refuses.
      // Only the owner's first turn chooses them.
      const { runtimeId } = chatRuntime
      const initialPick =
        body.initialSessionConfig &&
        runtimeId &&
        chatCtx.userId === run.userId &&
        isFirstTurn(body, null)
          ? offeredSessionConfig(
              (model) => runtimeModelCatalog(teamId, runtimeId, model, run.userId),
              body.initialSessionConfig,
            ).then(
              ({ kept }) => kept,
              () => {},
            )
          : undefined

      slackDelivery = await slackDeliveryPromise
      // A session bound to a Discord thread mirrors what is said in the app.
      if (!held)
        discordSink = await mirrorAppTurnToDiscord({
          sessionId,
          teamId,
          ...(body.continueAfterInterruption
            ? {}
            : { message: messages.findLast((message) => message.role === 'user') }),
        }).catch(() => null)
      if (discordSink) attachFrameSink(run, discordSink.frameSink)
      await isNewConversationPromise
      const kept = await initialPick

      if (kept && Object.keys(kept).length)
        await keepFirstSessionPick(sessionId, teamId, kept, {
          actorId: run.userId,
          via: 'new_chat',
          ...(chatCtx.client ? { client: chatCtx.client } : {}),
        })
      // The task's folder is fixed before its first session exists, by its owner only.
      if (body.workspace && runtimeId && chatCtx.userId === run.userId && isFirstTurn(body, null)) {
        // Mexerica (MEP-1574): a folder is not shared between a reserved Bot and any other session.
        await assertFolderSeparate(sessionId, teamId, body.workspace.path, runtimeId)
        await agentConversations().updateOne(
          {
            sessionId,
            teamId,
            userId: run.userId,
            workspace: { $exists: false },
            claudeCodePreview: { $exists: false },
          },
          { $set: { workspace: { kind: 'folder', path: body.workspace.path, runtimeId } } },
        )
      }
      await placeNewTask(body, { sessionId, teamId, userId: run.userId, actor: chatCtx.userId })
      const outcome = await chatTurnOrReaction({
        run,
        sessionId,
        teamId,
        userId: run.userId,
        actorUserId: chatCtx.userId,
        origin: chatCtx.agentOrigin,
        // The signed-in member posting from the app.
        humanTurn: true,
        signedIn: chatCtx.signedIn,
        catalogSignInId: chatCtx.catalogSignInId,
        messages,
        firstMessage: args.firstMessage,
        locale: args.locale,
        endpoint: chatRuntime.endpoint,
        ...(held
          ? {
              onComputerWaitAccepted: async () => {
                await persistAppTurn(run.userId, args)
              },
            }
          : {}),
        onRunHandoff: (next) => {
          if (slackDelivery) attachFrameSink(next, slackDelivery.frameSink)
          if (discordSink) attachFrameSink(next, discordSink.frameSink)
        },
        onTurnUsage: (report) => {
          recordRuntimeTurnUsage({
            sessionId,
            userId: run.userId,
            teamId,
            provider: chatRuntime.endpoint.provider ?? 'claude-code',
            ...report,
            actorUserId: chatCtx.userId,
            turnSource: 'app',
            runtimeId: chatRuntime.endpoint.runtimeId,
            deviceId: chatRuntime.endpoint.local?.deviceId,
          })
        },
        localToolsEnabled: chatCtx.localToolsEnabled,
        secretCardEnabled: chatCtx.secretCardEnabled,
        actionUndo: chatCtx.actionUndo,
        taskUndo: chatCtx.taskUndo,
        chartTypes: chatCtx.chartTypes,
        uiCatalog: chatCtx.uiCatalog,
        turnPauseClient: chatCtx.turnPauseClient,
        decisionReplyTo: decisionReplyOf(body),
        ...(args.queued ? { queued: args.queued, direct: args.direct } : {}),
        ...(args.scheduled && {
          scheduled: {
            ...args.scheduled,
            accepted: async () => {
              await persistAppTurn(run.userId, args)
              await args.scheduled?.accepted()
              await clearMemberLifecycleOnMessage(sessionId, chatCtx.userId)
            },
          },
        }),
        ...(body.continueAfterInterruption
          ? { resume: { ...(body.resumeReason ? { reason: body.resumeReason } : {}) } }
          : {}),
        ...(chatCtx.kubeContext ? { kubeContext: chatCtx.kubeContext } : {}),
        ...(chatCtx.canvasContext ? { canvasContext: chatCtx.canvasContext } : {}),
        ...(chatCtx.diagramId ? { diagramId: chatCtx.diagramId } : {}),
        currentUrl: chatCtx.currentUrl,
        ...(slack
          ? {
              slackThread: {
                teamId: slack.thread.slackWorkspaceId,
                channelId: slack.thread.slackChannelId,
                threadTs: slack.thread.slackThreadTs,
              },
            }
          : {}),
      })

      // Not awaited: it waits for the computer to come back, which may be never.
      if (outcome?.startsWith('connection-lost'))
        void noteLostTurn({ userId: run.userId, teamId, targetSessionId: sessionId })
      chatSpan.end()
    } catch (err) {
      pumpError = err
      const event = { error: 'agent.chat.request.error', queued: 'agent.chat.request.queued' }

      traceAgentChatRefusal(event, err, run.trace, {
        provider: chatRuntime.runtime,
        model_id: chatRuntime.runtime,
        aborted: run.abortController.signal.aborted,
        frame_count: run.frames.length,
        last_finish_reason: run.lastFinishReason,
      })
      chatSpan.end()
      if (!run.abortController.signal.aborted) {
        appendAgentRunError(run, err)
        appendAgentRunDone(run)
      }
      finishAgentRun(run)
    } finally {
      // Before the release starts the queue again: a send launched from it is done.
      if (args.queued && !args.direct)
        await queuedTurnEnded(run.userId, sessionId, args.queued, pumpError)
      // Release BEFORE finalize's serial Slack I/O: the claim exists to stop
      // two RUNS overlapping, and this run is over — holding it through the
      // card/transcript tail would 409 the desktop's machine-speed
      // continuations (client-tool re-POSTs, stall auto-resume).
      args.releaseClaim?.()
      await args.scheduled
        ?.ended()
        .catch((error: unknown) =>
          traceAgentChatError('agent.quota_schedule.settle_failed', error, run.trace, {}),
        )
      await discordSink?.finish().catch(() => {})
      if (slackDelivery) {
        await slackDelivery
          .finalize({ stopped: run.abortController.signal.aborted, error: pumpError })
          .catch(() => {})
      }
    }
  })
}
