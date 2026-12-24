// MEP-1981: `/compact` as an action of the app. It compacts the agent session behind a chat with the
// agent's own command, in a turn that stores no message and shows none.
import { randomUUID } from 'node:crypto'

import { getConversationBySessionId } from '@/lib/agent/db'
import { agentConversations, liveAttachment } from '@/lib/agent/db/shared'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { hasQueuedTranscriptMessage } from '@/lib/agent/pending-queue'
import { turnRunner } from '@/lib/agent/turn-runner'
import { runtimeProvider } from '@/lib/claude-code-preview/runtime-provider'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { probeExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { AppError } from '@/lib/errors'
import { signNuphosToken } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { computerWaitBarrier } from '@/mexerica/computer-wait/barrier'
import { IDLE_COMPACTION_SOURCE } from '@/mexerica/idle-compaction/policy'
import { endAgentSession } from '@/mexerica/rewind/session'

import { compactionResult, nativeCompactCommand, nothingToCompact } from './outcome'

import type { CompactionEvidence, CompactionResult } from './outcome'
import type { AgentConversation } from '@/lib/agent/db'

/** The recent history a new session starts on is at most about this many tokens (HISTORY_BUDGET_CHARS). */
const RENEW_ABOVE_TOKENS = 32_000

/** The sessions of the caller's own that answer in this conversation: itself, or a chat's Bots. */
export async function compactionTargets(
  conversation: AgentConversation,
  userId: string,
): Promise<AgentConversation[]> {
  const ids = conversation.agentSessionIds ?? []
  const own =
    conversation.kind !== 'channel'
      ? [conversation]
      : ids.length === 0
        ? []
        : await agentConversations()
            .find({
              sessionId: { $in: ids },
              userId,
              teamId: conversation.teamId,
              archivedAt: { $exists: false },
            })
            .toArray()
  const targets = own.filter((session) => session.userId === userId && session.teamId)

  if (targets.length > 0) return targets
  if (conversation.kind === 'channel' && ids.length === 0)
    throw new AppError(409, 'compaction_no_session', 'No AI answers in this chat')
  throw new AppError(403, 'compaction_not_owner', 'Only the owner can compact this session')
}

/** Drops the agent session, keeping the model; the next message opens one on the recent history. */
export async function renewSession(
  conversation: AgentConversation,
  end = endAgentSession,
): Promise<boolean> {
  const attachment = liveAttachment(conversation)

  if (!attachment) return false
  const pick = storedPick(attachment, runtimeProvider(conversation.agentRuntime))
  const { sessionId, userId, teamId } = conversation
  const { matchedCount } = await updateConversationSettings(
    { sessionId, userId, teamId, 'claudeCodePreview.openabSessionId': attachment.openabSessionId },
    {
      $set: {
        ...(Object.keys(pick).length > 0 ? { initialSessionConfig: pick } : {}),
        // As after a rewind: with no session on record, the next prompt opens one.
        mexericaRewoundAt: new Date(),
      },
      $unset: {
        claudeCodePreview: '',
        claudeCodePreviewContext: '',
        instructionsDigest: '',
        pendingUnsignedSteers: '',
      },
    },
    { actorId: userId, via: 'session_lost' },
  )

  if (matchedCount === 0) return false
  await end(conversation)

  return true
}

const live = {
  read: getConversationBySessionId as (id: string) => Promise<AgentConversation | null>,
  waiting: async (userId: string, sessionId: string) =>
    (await hasQueuedTranscriptMessage(userId, sessionId)) ||
    Boolean(await computerWaitBarrier(userId, sessionId)),
  active: turnRunner.hasActiveAgentRunForSession,
  claim: turnRunner.claimAgentRunForSession,
  probe: probeExecutionState,
  run: turnRunner.runAgentForTrigger,
  renew: (conversation: AgentConversation) => renewSession(conversation),
  token: (userId: string, sessionId: string) => signNuphosToken(userId, 3600, sessionId),
}

export type ManualCompactionDeps = typeof live

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

export async function compactSession(
  target: AgentConversation,
  deps: ManualCompactionDeps = live,
): Promise<CompactionResult> {
  const { sessionId, userId } = target

  if ((await deps.active(userId, sessionId)) || (await deps.waiting(userId, sessionId)))
    return 'busy'
  const release = await deps.claim(userId, sessionId)

  if (!release) return 'busy'
  try {
    // Read once no turn can start: it may have moved, or lost its session, meanwhile.
    const conversation = await deps.read(sessionId)

    if (!conversation || conversation.archivedAt || conversation.userId !== userId) return 'failed'
    if (!liveAttachment(conversation)) return 'nothing'
    if (
      conversation.inputRequests?.some(({ status }) => status === 'open') ||
      conversation.approvalCards?.some(({ status }) => status === 'waiting')
    )
      return 'busy'

    return await compactClaimed(conversation, deps)
  } catch (error) {
    if (nothingToCompact(errorText(error))) return 'nothing'
    logError('mexerica.manual_compaction.failed', error, { session_id: sessionId })

    return error instanceof AppError && error.code === 'runtime_offline' ? 'offline' : 'failed'
  } finally {
    release()
  }
}

async function compactClaimed(
  conversation: AgentConversation,
  deps: ManualCompactionDeps,
): Promise<CompactionResult> {
  const { sessionId, userId, teamId } = conversation
  const state = await deps.probe(conversation).catch(() => null)

  if (!state || state.schemaVersion !== 2 || state.state === 'disconnected') return 'offline'
  if (state.state === 'active' || !state.actions?.send) return 'busy'
  const command = nativeCompactCommand(runtimeProvider(conversation.agentRuntime), state.commands)

  if (!command) {
    if (state.contextUsage && state.contextUsage.usedTokens <= RENEW_ABOVE_TOKENS) return 'nothing'
    // Ending the session would end what still runs in it.
    if (Object.values(state.asyncTasks ?? {}).some((task) => task.state === 'running'))
      return 'busy'

    return (await deps.renew(conversation)) ? 'renewed' : 'failed'
  }
  let evidence: CompactionEvidence | undefined
  const ended = await deps.run({
    userId,
    teamId,
    sessionId,
    nuphosToken: deps.token(userId, sessionId),
    messages: [
      {
        id: `manual-compact:${randomUUID()}`,
        role: 'user',
        parts: [{ type: 'text', text: command }],
      },
    ],
    firstMessage: conversation.firstMessage,
    source: IDLE_COMPACTION_SOURCE,
    onManualCompaction: (seen) => {
      evidence = seen
    },
    origin: 'user',
    ...(conversation.credentialAccess ? { credentialAccess: conversation.credentialAccess } : {}),
    locale: conversation.metadata?.locale ?? 'en-US',
  })

  if (ended.status !== 'completed' || !evidence) return 'failed'

  return compactionResult(evidence, state.contextUsage)
}
