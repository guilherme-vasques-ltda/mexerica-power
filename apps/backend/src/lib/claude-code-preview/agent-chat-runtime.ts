// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica hooks */
import { getConversationPreviewAttachment, isTurnRevoked } from '@/lib/agent/db'
import { reportRefusedSignIn } from '@/lib/agent/devices/agent-registry-store'
import { assertOwnFolder } from '@/mexerica/computer-access/own-folder'
import { namingConnectors } from '@/mexerica/dispatched-tool/connector-title'
import { loadRefreshResumeFence, setSessionResumeFence } from '@/mexerica/handoff-admission'
import { sameRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { admitDelta } from '@/lib/agent/memory-slots/delta'
import { AppError } from '@/lib/errors'
import { OpenAbConnectionLostError } from './openab-acp-errors'
import { RunHandoff } from '@/lib/lifecycle'
import { matchesCompactionTarget } from '@/mexerica/auto-compaction/policy'
import { compactionBlocksPrompt, finishRuntimePrompt } from '@/mexerica/auto-compaction/runtime'
import {
  confirmTopicPromptModel,
  readPromptModel,
  requiringModel,
  topicModelUnavailable,
} from '@/mexerica/bot-topics/model'
import { confirmChromeModel } from '@/mexerica/chrome-extension/model-lock'
import { isChromeModelRefused } from '@/mexerica/chrome-extension/model-refusal'
import { confirmReviewerExecution } from '@/mexerica/berga/reviewer-evidence'
import { confirmRetryOutput } from '@/mexerica/berga/retry-evidence'
import { assertActiveReviewer } from '@/mexerica/berga/reviewer-prompt'
import { computerWaitDeliveryFor } from '@/mexerica/computer-wait/rules'
import { assertPiOn } from '@/mexerica/engine/pi-switch'
import { publicSearchUnavailable } from '@/mexerica/engine/public-search-policy'
import { captureReplyOrigin } from '@/mexerica/engine/reply-origin'
import { CUT_STOP_REASON, isClaudeCut } from '@/mexerica/cut-reply/cut'
import { prepareFileTouchTurn } from '@/mexerica/file-touch/preview'
import { historyGone } from '@/mexerica/session-history'
import { mexericaPromptContext } from '@/mexerica/turn-undo/prompt-context'
import { withZipContents } from '@/mexerica/zip/attached-zips'

import { registry } from './agent-chat-registry'
import {
  setClaudeCodeAutonomousPermissionHandler,
  setClaudeCodeAutonomousUpdateHandler,
} from './autonomous-session-observer'
import { markBackgroundWorkLost, noteLostInnerSession } from './background-work'
import { openConversationSession } from './open-conversation-session'
import { sessionMeta } from './openab-acp-session'
import {
  agentHostAway,
  OpenAbConnectError,
  OpenAbConnectionClosedError,
} from './openab-acp-connect'
import { pendingTurnDefaults } from './own-session-config'
import { codexAccountLookupFailed } from './plain-failure'
import { promptFailure, restoreNotices } from './prompt-failure'
import { promptLead } from './prompt-lead'
import { redactedPromptUpdates } from './redacted-prompt-updates'
import { materializeRuntimeAttachments } from './runtime-attachments'
import { noteTurnSignIn } from './runtime-auth-refusal'
import { assertConversationRuntimeAvailable } from './runtime-portability-store'
import { refusal } from './runtime-refusal'
import { modelPickedBy } from './session-config-record'
import {
  previewSessionPrincipalChanged,
  sessionContextStale,
  turnDefaults,
} from './session-context'
import { credentialPushTarget, pushSessionCredentials } from './session-credential-push'
import { probeExecutionState } from './session-execution-state'
import { observeSession, resumeSessionOn } from './session-reattach'
import {
  MAX_PREVIEW_CONVERSATION_ID_LENGTH,
  cancelActiveTeamTurn,
  RUNTIME_CWD,
} from './team-openab-runtime'
import { renewTurnCredentials } from './turn-credential-renewal'
import { probeFailure } from './turn-diagnostics'
import { cameBack } from '@/mexerica/calm-shutdown/moving'

import type { PromptTurnArgs } from './prompt-turn-args'
import type { TeamSession } from './team-openab-runtime'
import type { PreviewPromptResult } from '@/mexerica/auto-compaction/runtime'

export {
  previewRuntimeObservability,
  cancelPreviewConversationSession,
} from './agent-chat-registry'

export { openConversationSession } from './open-conversation-session'
export { setClaudeCodeAutonomousUpdateHandler, setClaudeCodeAutonomousPermissionHandler }
export type {
  ClaudeCodeAutonomousContext,
  ClaudeCodeAutonomousPermission,
  ClaudeCodeAutonomousUpdate,
} from './autonomous-session-observer'
export { resolveConversationChatRuntime } from './conversation-chat-route'
export type { ConversationChatRuntime } from './conversation-chat-route'

// A handoff lets go of the stream only; the runtime keeps running the turn.
const cancels = (signal: AbortSignal) => signal.aborted && !(signal.reason instanceof RunHandoff)

export {
  SESSION_CONTEXT_REFRESH_MS,
  previewSessionPrincipalChanged,
  sessionContextStale,
} from './session-context'

/** One active turn per OpenAB session. `unsent` means the agent never received it. */
export const runClaudeCodePreviewPrompt = (args: PromptTurnArgs) => {
  const pass = { opened: false, sent: false }
  const unreceived = (error: unknown) =>
    !pass.sent &&
    !cancels(args.signal) &&
    (error instanceof OpenAbConnectionLostError || error instanceof OpenAbConnectionClosedError)
  // Losing the computer fails the preparation in whatever way comes first: that is a stop.
  const lostAccess = async () =>
    !pass.sent && (await isTurnRevoked(args.conversationId, args.turnKey).catch(() => false))
  const again = async (error: unknown) => {
    // Its computer went to another server meanwhile: nothing reached the agent, so it starts over.
    const away = unreceived(error) || (!pass.sent && agentHostAway(error))

    if (
      away &&
      !cancels(args.signal) &&
      !(await lostAccess()) &&
      (await cameBack(args.endpoint.local))
    )
      return promptTurn(args, pass, pass.opened)
    throw error
  }
  const turn = promptTurn(args, pass)
    .catch(again)
    .catch(async (error: unknown): Promise<PreviewPromptResult> => {
      // A failed account lookup is queued to run again, which a turn stopped or revoked must not be.
      if (codexAccountLookupFailed(error)) {
        const revoked = await isTurnRevoked(args.conversationId, args.turnKey).catch(() => false)

        // A Stop can land during that read, so its flag is read after it.
        if (revoked || cancels(args.signal))
          return { stopReason: 'cancelled', ...(pass.sent ? {} : { unsent: true }) }
      }
      if (!cancels(args.signal) && (await lostAccess()))
        return { stopReason: 'cancelled', unsent: true }
      if (unreceived(error))
        throw new AppError(
          409,
          'runtime_offline',
          'The connection closed before the agent received the message.',
          undefined,
          { cause: error },
        )
      throw error
    })

  return noteTurnSignIn(args.teamId, args.endpoint.runtimeId, turn, reportRefusedSignIn)
}

/** `reopened`: an earlier pass of this turn made the session and lost its connection. */
async function promptTurn(
  args: PromptTurnArgs,
  pass: { opened: boolean; sent: boolean },
  reopened = false,
): Promise<PreviewPromptResult> {
  if (args.conversationId.length > MAX_PREVIEW_CONVERSATION_ID_LENGTH) {
    throw new Error('Conversation id is invalid.')
  }
  await assertConversationRuntimeAvailable(args.conversationId)
  const [currentAttachment, { pick: promptModel, strict, readChrome }] = await Promise.all([
    getConversationPreviewAttachment(args.conversationId, args.teamId),
    readPromptModel({
      sessionId: args.conversationId,
      teamId: args.teamId,
      userId: args.conversationOwnerUserId ?? args.userId,
    }),
  ])

  if (promptModel && promptModel.runtimeId !== args.endpoint.runtimeId)
    throw topicModelUnavailable()
  const { compaction, captureCompletionSnapshot: capture } = args
  const compactionTarget = compaction?.target

  // Mexerica (MEP-1981): with no session there is nothing to compact, and opening one here would
  // leave the next message without the history a new session starts on.
  if (
    (compaction && !currentAttachment) ||
    (compactionTarget && currentAttachment?.openabSessionId !== compactionTarget.sessionId)
  )
    return { stopReason: 'cancelled', unsent: true }
  if (!currentAttachment) await assertPiOn(args.teamId, args.endpoint.runtimeId)
  if (currentAttachment && !sameRuntimeUrl(currentAttachment.runtimeUrl, args.endpoint.url))
    throw new Error('Conversation runtime changed. Retry this message.')
  let fresh = reopened
  let created: boolean | undefined
  const open = () =>
    openConversationSession(
      args.teamId,
      args.conversationId,
      args.userId,
      args.locale,
      args.endpoint,
      args.mcpServers ?? [],
      args.systemPrompt,
      args.runtime,
      (made) => {
        fresh = true
        pass.opened = true
        created = made
      },
      args.conversationOwnerUserId ?? args.userId,
    )
  // Ask admission before resuming the session here: its output goes to the last replica
  // to resume it, so a refused message must not take a running turn away (#4540).
  const observe = (justCreated?: boolean) =>
    probeExecutionState(
      {
        teamId: args.teamId,
        sessionId: args.conversationId,
        userId: args.conversationOwnerUserId ?? args.userId,
        agentRuntime: args.endpoint.provider ?? 'claude-code',
        runtimeId: args.endpoint.runtimeId,
        claudeCodePreview: { runtimeUrl: args.endpoint.url, openabSessionId },
      },
      undefined,
      { created: justCreated },
    ).catch(async (cause: unknown) => {
      throw await probeFailure(cause, args.conversationId, args.endpoint)
    })
  const openabSessionId = currentAttachment?.openabSessionId ?? (await open()).openabSessionId
  const observed = await observe(created)

  if (compactionTarget && !matchesCompactionTarget(compactionTarget, observed))
    return { stopReason: 'cancelled', unsent: true }
  if (observed.schemaVersion === 2 && observed.phase === 'resume_disconnected') {
    if (args.publicSearchRevision) throw publicSearchUnavailable()
    await resumeSessionOn(await open(), await registry.acquire(args.teamId, args.endpoint))
    const reattached = await observe()

    // Still parked: the next prompt would only land here again. Fail this one.
    if (reattached.schemaVersion === 2 && reattached.phase === 'resume_disconnected')
      throw new Error('The agent could not be reattached to its background work. Try again later.')
    // The same refusal admission gives a busy runtime: the client keeps the
    // message queued and sends it once the continuation finishes.
    throw refusal(
      'Reconnected to the agent; it is continuing after a background task. Send again once it finishes.',
    )
  }
  // Background work it already had goes on above; nothing new starts.
  await assertPiOn(args.teamId, args.endpoint.runtimeId)
  if (observed.schemaVersion !== 2)
    throw new Error(
      typeof observed.label === 'string' ? observed.label : 'Agent is not accepting messages',
    )
  if (!observed.actions?.send)
    throw refusal(observed.label ?? 'The agent cannot accept a message yet')

  const session = await open()
  // A lost session found while opening may have moved the stored settings back to the pick.
  const attachment =
    fresh && currentAttachment
      ? await getConversationPreviewAttachment(args.conversationId, args.teamId)
      : currentAttachment
  const principalChanged = previewSessionPrincipalChanged(session, args.userId, args.runtime)

  const nextContext = {
    mcpServers: args.mcpServers ?? session.mcpServers,
    systemPrompt: args.systemPrompt ?? (principalChanged ? undefined : session.systemPrompt),
    runtime: {
      ...(args.runtime || principalChanged ? args.runtime : session.runtime),
      defaults: turnDefaults(session, attachment),
      // Fixed when the session opened; a turn's own runtime context never carries it.
      workingDirectory: session.runtime?.workingDirectory,
    },
    userId: args.userId,
    conversationOwnerUserId: args.conversationOwnerUserId ?? args.userId,
    locale: args.locale,
  }
  const activeTurn = {
    cancelled: cancels(args.signal),
    ...modelPickedBy(args.text, args.userId),
    ...(args.turnKey ? { turnKey: args.turnKey } : {}),
    ...(args.turnOrigin ? { turnOrigin: args.turnOrigin } : {}),
  } as NonNullable<TeamSession['activeTurn']>
  const onAbort = () => {
    if (!cancels(args.signal)) return
    activeTurn.cancelled = true
    if (session.activeTurn === activeTurn) cancelActiveTeamTurn(session)
  }

  let renewal: ReturnType<typeof renewTurnCredentials> | undefined
  let fileTouch: ReturnType<typeof prepareFileTouchTurn>

  args.signal.addEventListener('abort', onAbort, { once: true })
  try {
    // Later turns stay on the runtime the conversation was placed on, even if
    // the team's resolved runtime set has changed since.
    const client = await registry.acquire(session.teamId, session.endpoint)

    activeTurn.client = client
    await assertOwnFolder(
      args.conversationId,
      {
        runtimeId: args.endpoint.runtimeId,
        provider: args.endpoint.provider ?? nextContext.runtime.provider,
      },
      nextContext.runtime.env,
      () => client.initialize(),
    )
    if (activeTurn.cancelled) return { stopReason: 'cancelled', unsent: true }
    nextContext.runtime.defaults = await pendingTurnDefaults(client, session, attachment)
    if (promptModel) {
      nextContext.runtime.defaults = { ...nextContext.runtime.defaults, model: promptModel.modelId }
      nextContext.runtime.requiredModel = promptModel.modelId
    }
    if (activeTurn.cancelled) return { stopReason: 'cancelled', unsent: true }
    // Even on the same transport a different actor needs fresh credentials and context.
    const rebind = session.client !== client || principalChanged

    if (rebind || sessionContextStale(session, Date.now())) {
      const fence = await loadRefreshResumeFence(session, args.conversationId, args.teamId)
      const { alive } = await client.loadSession(
        session.openabSessionId,
        RUNTIME_CWD,
        nextContext.mcpServers,
        nextContext.systemPrompt,
        nextContext.runtime,
        fence,
      )

      if (fence) setSessionResumeFence(session, fence)
      session.contextDeliveredAt = Date.now()
      if (!alive) {
        const lost = await noteLostInnerSession(session, nextContext.runtime.defaults)

        fresh = lost.fresh
        nextContext.runtime.defaults = {
          ...lost.defaults,
          ...(promptModel ? { model: promptModel.modelId } : {}),
        }
      }
      if (activeTurn.cancelled) return { stopReason: 'cancelled', unsent: true }
      // Transport routing only; runtime admission owns execution.
      if (rebind) {
        session.client = client
        observeSession(session)
      }
    }
    const files = args.attachments ?? []
    const attachments = await withZipContents(
      args.userId,
      files,
      materializeRuntimeAttachments(
        args.teamId,
        args.conversationOwnerUserId ?? args.userId,
        args.endpoint,
        files,
      ),
    )

    if (activeTurn.cancelled) return { stopReason: 'cancelled', unsent: true }
    const target = credentialPushTarget(session)
    const text = redactedPromptUpdates(args.onTextDelta, args.onAgentUpdate, target, () => {
      if (activeTurn.cancelled || args.signal.aborted) return
      void confirmRetryOutput(
        {
          teamId: args.teamId,
          userId: args.conversationOwnerUserId ?? args.userId,
          sessionId: args.conversationId,
        },
        args.delegationInputId,
      )
    })

    if (args.renewRuntimeEnv)
      renewal = renewTurnCredentials({
        installed: nextContext.runtime.env,
        mint: args.renewRuntimeEnv,
        push: (expected, next) => pushSessionCredentials(target, expected, next),
      })
    let personal = compaction
      ? undefined
      : ((await args.personalMemory?.(session).catch(() => {})) ?? undefined)
    const projectMemory = (await args.projectMemory?.(session).catch(() => {})) ?? undefined

    if (args.projectMemory && session.runtime?.workingDirectory && !projectMemory)
      personal = undefined

    if (activeTurn.cancelled) return { stopReason: 'cancelled', unsent: true }
    // Nothing asked the runtime about a session this turn made, so a connection lost since shows
    // only here. The prompt was not sent yet: start over, now asking as for any other session.
    if (created && (await registry.acquire(session.teamId, session.endpoint)) !== client) {
      renewal?.stop()

      return await promptTurn(args, pass, true)
    }
    const computerWaitDelivery = args.authorizeComputerWait
      ? await computerWaitDeliveryFor(client.supportsComputerWait, args.authorizeComputerWait)
      : undefined

    if (compaction && fresh) {
      await markBackgroundWorkLost(session, 'session_lost')

      return { stopReason: 'cancelled', unsent: true }
    }
    if (compaction && (await compactionBlocksPrompt(args, session.openabSessionId, fresh)))
      return { stopReason: 'cancelled', unsent: true }
    if (activeTurn.cancelled) return { stopReason: 'cancelled', unsent: true }
    if (!args.publicSearchRevision && !compaction)
      fileTouch = prepareFileTouchTurn(session, args, activeTurn, fresh)
    const fileTouchLead = await fileTouch?.lead()

    const reviewer =
      strict && promptModel ? await assertActiveReviewer(args, promptModel) : undefined

    if (promptModel)
      await confirmTopicPromptModel(
        client,
        session.openabSessionId,
        { teamId: args.teamId, userId: args.conversationOwnerUserId ?? args.userId },
        promptModel,
        {
          strict,
          restore: async () =>
            requiringModel(
              {
                cwd: RUNTIME_CWD,
                mcpServers: nextContext.mcpServers,
                ...sessionMeta(nextContext.systemPrompt, nextContext.runtime),
              },
              promptModel.modelId,
            ),
        },
      )
    // Nobody asked for a compaction of the server's own: it is left for when the model may read this.
    const unasked = (error: unknown) => {
      if (compactionTarget && isChromeModelRefused(error)) return true
      throw error
    }
    const skipped =
      readChrome &&
      (await confirmChromeModel(client, session.openabSessionId, {
        provider: args.endpoint.provider,
        runtimeId: args.endpoint.runtimeId,
        picked: nextContext.runtime.defaults?.model,
        locale: args.locale,
        restore: () => ({
          cwd: RUNTIME_CWD,
          mcpServers: nextContext.mcpServers,
          ...sessionMeta(nextContext.systemPrompt, nextContext.runtime),
        }),
      }).then(() => false, unasked))

    if (skipped || activeTurn.cancelled) return { stopReason: 'cancelled', unsent: true }
    if (args.endpoint.engineKind || args.endpoint.provider === 'pi') {
      await captureReplyOrigin(
        args,
        session.openabSessionId,
        nextContext.runtime.defaults?.model,
        client,
      ).catch(() => {})
      if (activeTurn.cancelled) return { stopReason: 'cancelled', unsent: true }
    }
    const putBack: (() => Promise<unknown>)[] = []
    // A cancelled or refused turn has not delivered the notices consumed by promptLead.
    let prepared
    let projectFolder
    let ready = false

    try {
      prepared = await promptLead(session, args, fresh, attachments.length > 0, putBack)
      projectFolder = await args.projectFolder?.()
      if (
        activeTurn.cancelled ||
        (await isTurnRevoked(args.conversationId, args.turnKey)) ||
        (args.beforePrompt && !(await args.beforePrompt()))
      )
        return { stopReason: 'cancelled', unsent: true }
      pass.sent = true
      ready = true
    } finally {
      if (!ready) await restoreNotices(session, putBack)
    }
    let acceptedRules: Promise<void> | undefined
    const deliver = ({ lead, given, instructions }: Awaited<ReturnType<typeof promptLead>>) =>
      client.prompt(
        session.openabSessionId,
        args.text,
        text.onTextDelta,
        fileTouch?.forwardUpdates(text.onAgentUpdate) ?? text.onAgentUpdate,
        namingConnectors(args.onPermissionRequest, nextContext.mcpServers),
        () => {
          session.endTurnBeforePrompt?.()
          args.onPromptAccepted?.()
          if (!activeTurn.cancelled) admitDelta(session, personal)
          Object.assign(session, nextContext)
          const recorded = given?.()

          if (args.openingProjectRequest) acceptedRules = recorded
          else void recorded
          session.turnKey = args.turnKey
          session.nextPromptExecutionId = args.executionId
          session.turnOrigin = args.turnOrigin
          activeTurn.acceptedAt = Date.now()
          session.activeTurn = activeTurn
          fileTouch?.accepted()
          if (activeTurn.cancelled) client.cancel(session.openabSessionId)
        },
        {
          ...nextContext,
          instructionsUpdate: instructions,
          engineTopicRelay: args.engineTopicRelay,
          projectMemory,
          projectFolder,
          computerWaitDelivery,
          triggerTimeoutMs: args.triggerTimeoutMs,
          ...mexericaPromptContext(args, session),
        },
        attachments,
        [personal, fileTouchLead, lead].filter(Boolean).join('\n\n'),
      )
    const result = await deliver(prepared)
      .catch(async (error: unknown) => {
        if (!historyGone(error)) throw error
        await markBackgroundWorkLost(session, 'session_lost')
        if (compaction || activeTurn.cancelled) return { stopReason: 'cancelled', unsent: true }

        return deliver(await promptLead(session, args, true, attachments.length > 0, putBack))
      })
      .catch(async (error: unknown) => {
        if (isClaudeCut(error)) return { stopReason: CUT_STOP_REASON }
        // The connection had closed already, so the client sent nothing.
        if (error instanceof OpenAbConnectError) pass.sent = false
        throw await promptFailure(error, session, nextContext.runtime.defaults, putBack)
      })
      .finally(async () => {
        text.flush()
        await acceptedRules
      })

    if ('unsent' in result) return { stopReason: 'cancelled', unsent: true }
    if (reviewer && promptModel) await confirmReviewerExecution(reviewer, promptModel, result)

    return await finishRuntimePrompt(client, session, result, text.last(), capture)
  } finally {
    fileTouch?.stop()
    renewal?.stop()
    args.signal.removeEventListener('abort', onAbort)
    if (session.activeTurn === activeTurn) {
      session.activeTurn = undefined
    }
  }
}
