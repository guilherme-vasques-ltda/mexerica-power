// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica hooks */
import { randomUUID } from 'node:crypto'

import { initializeSessionBypass } from '@/lib/agent/auto-mode/store'
import { isAutomationInput } from '@/lib/agent/automation-input'
import { getConversationBySessionId } from '@/lib/agent/db'
import { keepFirstSessionPick } from '@/lib/agent/db/conversations-runtime'
import { startTraceSpan } from '@/lib/agent/tracing'
import { recordRuntimeTurnUsage } from '@/lib/agent/turn-usage-record'
import { registry } from '@/lib/claude-code-preview/agent-chat-registry'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'
import { fallBackBeforeTurn } from '@/lib/claude-code-preview/runtime-fallback'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { classifyTurn } from '@/lib/push/turn-outcome'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { assertNotBlocked } from '@/mexerica/account-standing'
import { compactionTurnKey } from '@/mexerica/auto-compaction/active-turn'
import { runRestrictedTopicAnswer } from '@/mexerica/bot-topics/restricted-answer'
import { assertRecoveryAccount } from '@/mexerica/routine-reconnect/state'
import { publicSearchUnavailable } from '@/mexerica/engine/public-search-policy'
import { IDLE_COMPACTION_SOURCE } from '@/mexerica/idle-compaction/policy'
import { triggerTurnLimits } from '@/mexerica/trigger-timeout'
import { isPauseNote } from '@/mexerica/turn-pause/actor'
import { latestChatClient } from '@/mexerica/chat-ui/channel-client'
import { TurnPaused } from '@/mexerica/turn-pause/guard'

import { ensurePreviewChannelCredentialsSafe } from './chat-preview-credentials'
import { isHeadlessPublicSearch, runClaudeCodePreviewChatTurn } from './chat-preview-turn'
import { HEADLESS_TURN_DEADLINE_MS } from './constants'
import {
  appendAgentRunDone,
  appendAgentRunError,
  appendAgentRunPhase,
  finishAgentRun,
} from './run-frames'
import { HUMAN_SENDER_SOURCES, attachAgentRunFrameSink, createAgentRun } from './run-registry'
import { persistAcceptedConversationTurn } from './transcript'
import { recordTriggerRunFailure } from './trigger-run-observability'
import { acceptAgentRun, turnInputMessages } from './turn-start-frame'
import { restoreArchivedForTurn } from './turn-unarchive'

import type { AgentRun, AgentRunTrace } from './types'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { AgentRunOutcome, TriggerRunParams } from '@/lib/agent/turn-runner'

export type { AgentRunFrameSink, TriggerRunParams } from '@/lib/agent/turn-runner'

const UNATTENDED_SOURCES = new Set(['agent.trigger', 'agent.resource', 'agent.thread'])

function observeRepeatedFailures(source: string, params: TriggerRunParams): boolean {
  if (!UNATTENDED_SOURCES.has(source) || params.channelIds?.length) return false
  const inputs = turnInputMessages(params.messages)
  const scheduledTriggerId =
    source === 'agent.resource' && inputs.length === 1 ? params.scheduledTriggerId : undefined

  return (
    inputs.length > 0 &&
    inputs.every((message) => isAutomationInput(message.metadata, scheduledTriggerId))
  )
}

/**
 * Runs a trigger without an HTTP stream. The resumable AgentRun lets the UI
 * follow an active session, including turns accepted through Slack.
 */
export async function executeAgentForTrigger(params: TriggerRunParams): Promise<AgentRunOutcome> {
  const { userId, teamId, sessionId, messages, firstMessage } = params
  const conversationOwnerUserId = params.conversationOwnerUserId ?? userId

  await assertNotBlocked(userId, conversationOwnerUserId)
  const source = params.source ?? 'agent.trigger'
  const recovery = params.recoveryAccount
  const channelDefaults = source === 'discord.agent' || source === 'slack.agent'
  const fullAccessDefault =
    !recovery &&
    source !== 'agent.resource' &&
    (channelDefaults || (params.origin ?? 'user') !== 'user')
  // A resource turn that runs as someone other than the owner was started by that person: the
  // button of a paused turn (MEP-1574), or an answer to a question. It acts as them, as a message
  // of theirs would.
  const humanTurn =
    HUMAN_SENDER_SOURCES.has(source) ||
    (source === 'agent.resource' && userId !== conversationOwnerUserId)
  const locale = params.locale ?? 'en-US'
  // Callers hold the session's run claim before an existing conversation runs.
  const compact = source === IDLE_COMPACTION_SOURCE
  const requestId = compact ? compactionTurnKey() : randomUUID()
  const streamId = randomUUID()
  const topicQuestion = Boolean(params.botTopicQuestionIds?.length)
  const stored = await getConversationBySessionId(sessionId)
  const publicSearch = !topicQuestion && isHeadlessPublicSearch(messages, stored, compact)

  if (
    topicQuestion &&
    (!stored || stored.archivedAt || stored.userId !== userId || stored.teamId !== teamId)
  )
    return { status: 'completed', finishReason: 'bot_topic_answer_unavailable' }
  if (
    stored?.botTopicOf &&
    ((!compact && !params.botTopicDelivery) ||
      stored.userId !== userId ||
      stored.teamId !== teamId ||
      stored.archivedAt)
  )
    throw new AppError(404, 'not_found', 'Conversation not found')

  if (compact && (!stored || stored.archivedAt))
    return { status: 'failed', finishReason: 'compaction_session_unavailable' }

  if (recovery) await assertRecoveryAccount(recovery, stored)

  const maybeNew = !publicSearch && messages.length === 1 && messages[0]?.role === 'user'
  const existingConversation =
    publicSearch || compact || topicQuestion || recovery
      ? stored
      : await fallBackBeforeTurn(stored, userId, true)
  const chatRuntime = await resolveConversationChatRuntime(teamId, existingConversation, {
    userId,
    ownerUserId: conversationOwnerUserId,
    sessionId,
    source,
    ...(params.runtimeId ? { runtimeId: params.runtimeId } : {}),
  })

  if (recovery && chatRuntime.runtimeId !== recovery.runtimeId)
    throw new AppError(
      409,
      'routine_reconnect_closed',
      'This routine decision is no longer available.',
    )
  if (publicSearch && chatRuntime.endpoint.provider !== 'mexerica-engine')
    throw publicSearchUnavailable()

  if (!topicQuestion) await restoreArchivedForTurn(existingConversation, params)
  // A conversation opened over MCP starts with the app's default selection, as a
  // new chat does; a Task under a Bot uses the Bot's instead, and one an agent opens its opener's.
  const mcpFirstTurn =
    source === 'mcp' && !existingConversation && !params.parentSessionId && !params.openedByAgent

  const chatSpan = startTraceSpan({
    name: 'turn',
    type: 'task',
    metadata: {
      route: source,
      requestId,
      userId,
      conversationOwnerUserId,
      sessionId,
      teamId,
      streamId,
      locale,
      provider: chatRuntime.runtime,
      modelId: chatRuntime.runtime,
      isNewConversation: maybeNew,
      messageCount: messages.length,
    },
  })

  // Desktop observes the same durable run even when a teammate acts.
  const runTrace: AgentRunTrace = {
    requestId,
    userId,
    sessionId,
    ...(teamId ? { teamId } : {}),
    streamId,
    route: source,
    method: 'TRIGGER',
    chatSpan,
  }
  const run = createAgentRun(conversationOwnerUserId, sessionId, streamId, runTrace, {
    channelIds: params.channelIds,
    channelWoken: params.channelWoken,
    humanTurn,
    // MEP-1981: a compaction's key says what it is to the replica that carries it on.
    ...(compact ? { executionId: requestId } : {}),
  })

  // Every caller of this function is headless — nobody on the other end can
  // press Stop, so the turn needs an outer bound of its own.
  run.deadlineAt = Date.now() + HEADLESS_TURN_DEADLINE_MS
  acceptAgentRun(run, compact ? [] : messages)

  let activeRun = run
  const attachFrameSink = (target: AgentRun) => {
    activeRun = target
    if (!params.frameSink) return
    attachAgentRunFrameSink(target, params.frameSink, 'agent.trigger.frame_sink.error', {
      request_id: requestId,
      session_id: sessionId,
      stream_id: target.streamId,
      source,
    })
  }

  attachFrameSink(run)

  try {
    if (params.botTopicQuestionIds?.length && chatRuntime.runtime !== 'mexerica-engine') {
      const answered =
        teamId &&
        userId === conversationOwnerUserId &&
        (await runRestrictedTopicAnswer(
          { sessionId, userId, teamId, turnKey: run.executionId ?? requestId, locale },
          { ...chatRuntime.endpoint, provider: chatRuntime.runtime },
          params.botTopicQuestionIds,
          run.abortController.signal,
        ).catch(() => false))

      chatSpan.end()
      appendAgentRunDone(run)
      finishAgentRun(run)

      return {
        status: 'completed',
        finishReason: answered ? 'stop' : 'bot_topic_answer_unavailable',
      }
    }
    if (fullAccessDefault) await initializeSessionBypass(sessionId, userId, true)
    appendAgentRunPhase(run, 'saving-turn')
    const isNewConversationPromise = (
      compact
        ? Promise.resolve(null)
        : persistAcceptedConversationTurn({
            sessionId,
            userId: conversationOwnerUserId,
            teamId,
            messages,
            firstMessage,
            locale,
            credentialAccess:
              conversationOwnerUserId === userId ? params.credentialAccess : undefined,
            source,
            trigger: params.trigger,
            client: params.client,
            agentRuntime: chatRuntime.runtime,
            runtimeId: chatRuntime.runtimeId,
            runtimeLabel: chatRuntime.runtimeLabel,
            ...(params.parentSessionId ? { parentSessionId: params.parentSessionId } : {}),
            ...(params.webhookId ? { webhookId: params.webhookId } : {}),
          })
    )
      .then((acceptedTurn) => acceptedTurn?.isNew ?? (!compact && maybeNew))
      .catch((err: unknown) => {
        logError('agent.trigger.accepted_turn_persist.error', err, {
          request_id: requestId,
          user_id: userId,
          session_id: sessionId,
          team_id: teamId,
          stream_id: streamId,
          source,
        })
        throw err
      })

    if (!teamId) throw new Error('An agent conversation is missing its Team scope.')
    const [, , slackThread] = await Promise.all([
      // The accepted-turn write stays authoritative: the preflight below is best-effort,
      // but a failed durable Claude conversation must still prevent the runtime prompt.
      isNewConversationPromise,
      ensurePreviewChannelCredentialsSafe({
        selectAllCredentials: channelDefaults,
        appDefaults: mcpFirstTurn,
        channelOriginated:
          channelDefaults || mcpFirstTurn || Boolean(params.slackReply ?? params.larkReply),
        sessionId,
        teamId,
        actorUserId: userId,
        conversationOwnerUserId,
        acceptedTurn: isNewConversationPromise,
        requestId,
        source,
      }),
      getSlackAgentThreadBySessionId(sessionId).catch(() => null),
    ])

    // Fixed before the first session exists, as the app's first-turn pick is.
    if (params.initialSessionConfig && (await isNewConversationPromise))
      await keepFirstSessionPick(sessionId, teamId, params.initialSessionConfig, {
        actorId: params.userId,
        via: source === 'mcp' ? 'mcp_ask' : 'trigger',
        ...(params.client?.name ? { client: params.client.name.slice(0, 80) } : {}),
      })
    const client = await latestChatClient(params.channelIds)
    const ended = await runClaudeCodePreviewChatTurn({
      run,
      sessionId,
      teamId,
      userId: conversationOwnerUserId,
      actorUserId: userId,
      origin: params.origin ?? 'user',
      botTopicQuestionIds: params.botTopicQuestionIds,
      scheduledTriggerId: params.scheduledTriggerId,
      automationId: params.automationId,
      automationInstructions: params.automationInstructions,
      packageRoutineId: params.packageRoutineId,
      ...(recovery ? { routineRecovery: recovery } : {}),
      rehearsal: params.rehearsal,
      ...triggerTurnLimits(params.triggerTimeoutSeconds, HEADLESS_TURN_DEADLINE_MS),
      turnSource: source,
      compactionTarget: params.compactionTarget,
      onManualCompaction: params.onManualCompaction,
      ...(params.trigger?.kind ? { triggerKind: params.trigger.kind } : {}),
      observeRepeatedFailures: observeRepeatedFailures(source, params),
      // Only bridges whose actor is the verified human sender act as that sender;
      // triggers, agent threads and resource events act as the session owner.
      humanTurn,
      // The app that pressed a pause's button draws the card, so the same loop can pause again.
      // In a chat, the app its last person wrote in says whether it draws it (MEP-1787).
      uiCatalog: client.uiCatalog,
      chartTypes: client.chartTypes,
      turnPauseClient:
        isPauseNote({
          source,
          metadata: messages.at(-1)?.metadata as MessageMetadata | undefined,
        }) || client.turnPauseClient === true,
      messages,
      firstMessage,
      locale,
      endpoint: chatRuntime.endpoint,
      onRunHandoff: attachFrameSink,
      ...(params.onPromptLost ? { onPromptLost: params.onPromptLost } : {}),
      ...(params.onCutAfterActing ? { onCutAfterActing: params.onCutAfterActing } : {}),
      onTurnUsage: (report) => {
        recordRuntimeTurnUsage({
          sessionId,
          userId: conversationOwnerUserId,
          teamId,
          provider: chatRuntime.endpoint.provider ?? 'claude-code',
          ...report,
          actorUserId: humanTurn ? userId : conversationOwnerUserId,
          turnSource: source,
          runtimeId: chatRuntime.endpoint.runtimeId,
          deviceId: chatRuntime.endpoint.local?.deviceId,
          ...(params.trigger ? { trigger: params.trigger } : {}),
        })
      },
      ...(channelDefaults || /^(lark|whatsapp)\.agent$/.test(source) ? { channelTurn: true } : {}),
      ...(params.turnContext ? { turnContext: params.turnContext } : {}),
      ...(params.clientResendsRefusal ? { clientResendsRefusal: true } : {}),
      ...(params.waitsOutUsage ? { waitsOutUsage: true } : {}),
      ...(params.startedBy ? { startedBy: params.startedBy, startedWith: params.startedWith } : {}),
      ...(slackThread && {
        slackThread: {
          teamId: slackThread.slackWorkspaceId,
          channelId: slackThread.slackChannelId,
          threadTs: slackThread.slackThreadTs,
        },
      }),
    })

    chatSpan.end()
    if (source === 'agent.resource') await activeRun.activityRecorded
    const aborted = activeRun.abortController.signal.aborted
    const finished =
      !aborted &&
      classifyTurn({
        frames: activeRun.frames,
        aborted,
        awaitingAuthorization: activeRun.awaitingAuthorization,
        awaitingDecision: activeRun.awaitingDecision,
      })?.kind === 'finished'
    // Mexerica (MEP-1627): a turn another conversation started may answer a queued fire too.
    const ranToEnd =
      finished && run.ranToEnd
        ? { ranToEnd: true as const, ...(activeRun.noNews ? { noNews: activeRun.noNews } : {}) }
        : {}

    if (source === 'agent.resource') {
      if (!ended && !finished) return { status: 'completed', finishReason: 'incomplete' }

      return {
        status: 'completed',
        finishReason: ended ?? activeRun.lastFinishReason ?? 'stop',
        ...ranToEnd,
      }
    }

    return {
      status: compact && ended ? 'failed' : 'completed',
      finishReason: ended ?? 'stop',
      ...ranToEnd,
    }
  } catch (err) {
    const failed = recordTriggerRunFailure(
      err,
      runTrace,
      source,
      teamId ? registry.connectionInfo(teamId, [chatRuntime.endpoint.url]) : {},
      { clientResendsRefusal: params.clientResendsRefusal, waitsOutUsage: params.waitsOutUsage },
    )

    chatSpan.end()
    if (!activeRun.done) {
      if (!activeRun.abortController.signal.aborted) {
        if (failed && !params.onManualCompaction) appendAgentRunError(activeRun, err)
        appendAgentRunDone(activeRun)
      }
      finishAgentRun(activeRun)
    }
    // A paused turn did not fail: its card owns what comes next, so its chat gets no error line.
    if (activeRun.abortController.signal.reason instanceof TurnPaused)
      return { status: 'completed', finishReason: 'cancelled' }
    throw err
  }
}
