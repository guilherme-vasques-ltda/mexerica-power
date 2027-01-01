// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { ObjectId } from 'mongodb'

import { agentConversations, getConversationBySessionId } from '@/lib/agent/db'
import { pushTimelineEvent } from '@/lib/agent/db/participants'
import { conversationSettings } from '@/lib/agent/db/settings-history'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { continueOn } from '@/mexerica/ai-fallback/continue-on'
import { fallbackCandidatesForModel } from '@/mexerica/ai-fallback/equivalent-models'
import { heldOnPi } from '@/mexerica/engine/pi-switch'
import { isBergaStep } from '@/mexerica/berga/step-key'
import { cloudWorkRuntime } from '@/mexerica/cloud-work/device'
import { endUsageWait } from '@/mexerica/limit-continuation/moved'
import { quotaSpentByTurn } from '@/mexerica/opencode-turn-quota'
import { teamRuntimeFallbacks } from '@/models'

import { resolveConversationChatRuntime } from './conversation-chat-route'
import { moveConversationRuntime } from './conversation-runtime-move'
import { turnFailureCause } from './openab-acp-errors'
import { userSetupFailure } from './plain-failure'
import { listRuntimeInstances, listRuntimeQuotas } from './runtime-catalog'
import { turnActed } from './runtime-refusal'

import type { RuntimeInstance } from './runtime-instances'
import type { RuntimeQuota } from './runtime-quota'
import type { AgentConversation } from '@/lib/agent/db'
import type { RuntimeFallbackReason } from '@/lib/agent/db/timeline-events'

const LOW_PERCENT_LEFT = 10
/** A tenth of a week is most of a day's work, so a long window is used closer to its end. */
const LOW_PERCENT_LEFT_LONG = 5
const LONG_WINDOW = /^(?:weekly|monthly|billing cycle)/iu
/** A window this close to its reset is not worth leaving the agent for. */
const RESET_GRACE_MS = 30 * 60_000
/** An agent a turn failed on is not tried again for this long, so a fallback never loops. */
const FAILED_FOR_MS = 60 * 60_000
/** The move is refused for the conversation, not the destination: trying others is pointless. */
const CONVERSATION_REFUSALS = new Set([
  'conversation_busy',
  'conversation_read_only',
  'runtime_moving',
  'runtime_move_conflict',
  'runtime_coordination_unavailable',
  'runtime_environment_mismatch',
])

type Conversation = AgentConversation & { teamId: string; runtimeId: string }

/** The turn failed because of the agent: out of usage, signed out, unreachable, or not serving its model. */
export function runtimeFailed(error: unknown): boolean {
  return turnFailureCause(error) !== 'other' || userSetupFailure(error) === 'model_unavailable'
}

/**
 * Where a turn sent by `actorId` may run, among the agents they may use. Only the owner
 * runs on their own computers; anyone may run on a Box or a team agent. A teammate's shared
 * computer is never chosen without a person choosing it.
 */
function usableBy(instance: RuntimeInstance, conversation: Conversation, actorId: string) {
  if (instance.kind !== 'local') return true

  return (
    !instance.local?.shared && (actorId === conversation.userId || Boolean(instance.local?.box))
  )
}

/** A Box asleep is woken by the turn; moving away would strand its files. */
async function onBox(conversation: Conversation): Promise<boolean> {
  const instances = await listRuntimeInstances(conversation.teamId, conversation.userId)

  return Boolean(instances.find((entry) => entry.id === conversation.runtimeId)?.local?.box)
}

/** Some usage window is under its margin (10%, or 5% of a week or more) and does not reset within 30 minutes. */
export function lowOnUsage(quota: RuntimeQuota | undefined, now = Date.now()): boolean {
  if (!quota?.available) return false

  return quota.windows.some(
    (window) =>
      100 - window.usedPercent <
        (LONG_WINDOW.test(window.label) ? LOW_PERCENT_LEFT_LONG : LOW_PERCENT_LEFT) &&
      !(window.resetsAt && Date.parse(window.resetsAt) - now < RESET_GRACE_MS),
  )
}

/** The agents a turn failed on within the last hour. */
function recentlyFailed(conversation: AgentConversation, now = Date.now()): string[] {
  const failed = conversation.runtimeFallback

  return failed && now - failed.at.getTime() < FAILED_FOR_MS ? failed.failed : []
}

/** The agents after the conversation's own, each the fallback of the one before, until one repeats. */
async function fallbackList(conversation: Conversation): Promise<string[]> {
  const { sessionId: workId, teamId, userId, runtimeId } = conversation

  // The dispatcher's per-Bot rule already picked this Task's machine, including any allowed backup.
  if (
    runtimeId === cloudWorkRuntime({ workId, teamId, userId }) ||
    conversation.botTopicOf ||
    conversation.agentRuntime === 'mexerica-engine' ||
    // Mexerica: it came from the embedded engine, which never left its connection on its own either.
    (conversation.agentRuntime === 'pi' && conversation.mexericaPiMove) ||
    // Its owner chooses where it goes on (pi-switch.ts).
    (await heldOnPi(conversation)) ||
    isBergaStep(conversation.delegation?.requestId)
  )
    return []
  const docs = await teamRuntimeFallbacks()
    .find({ teamId: new ObjectId(conversation.teamId) })
    .toArray()
  const next = new Map(docs.map((doc) => [doc.runtimeId, doc.fallbackRuntimeId]))
  const list = [conversation.runtimeId]

  for (let id = next.get(conversation.runtimeId); id && !list.includes(id); id = next.get(id))
    list.push(id)

  return list.slice(1)
}

function placed(conversation: AgentConversation | null): conversation is Conversation {
  return Boolean(conversation?.teamId && conversation.runtimeId)
}

/**
 * Moves the conversation to the first agent in its fallback list that
 * is usable: not the current one, not low on usage, not failed within the hour,
 * and accepted by the move itself (enabled, online, ready). Returns the moved
 * conversation, or null when nothing was moved. When the turn cannot run where
 * it is, a stop is recorded with each agent's reason.
 */
async function fallBack(
  conversation: Conversation,
  list: string[],
  reason: RuntimeFallbackReason,
  options: { actorId: string; claimed: boolean },
): Promise<AgentConversation | null> {
  const { teamId, userId, runtimeId } = conversation
  const model = conversationSettings(conversation).model?.value
  const candidates = await fallbackCandidatesForModel(teamId, list, { runtimeId, model })
  const instances = await listRuntimeInstances(teamId, options.actorId)
  const listed = candidates.flatMap(({ id }) =>
    instances.filter(
      (instance) => instance.id === id && usableBy(instance, conversation, options.actorId),
    ),
  )
  const quotas = await listRuntimeQuotas(listed)
  const failed = recentlyFailed(conversation)
  const skipped: { label: string; reason: string }[] = []

  for (const { id, requiredModel } of candidates) {
    const instance = listed.find((candidate) => candidate.id === id)

    // Skip unavailable models and computers this sender cannot use without naming them.
    if (id === runtimeId || !instance || instance.local?.modelOff) continue
    const ref = instance.kind === 'local' ? parseLocalRuntimeId(id) : undefined

    // An explicit cloud placement uses a computer and hours reserved for that work alone.
    if (ref && (await getAgentDevice(ref.userId, ref.deviceId))?.cloudWork) continue
    if (failed.includes(id)) skipped.push({ label: instance.label, reason: 'failed recently' })
    else if (lowOnUsage(quotaSpentByTurn(quotas.find((quota) => quota.runtimeId === id))))
      skipped.push({ label: instance.label, reason: 'low on usage' })
    else {
      try {
        await moveConversationRuntime(conversation, id, userId, {
          reason,
          claimed: options.claimed,
          ...(requiredModel && model
            ? { equivalentModel: { from: model, to: requiredModel } }
            : {}),
        })

        return await getConversationBySessionId(conversation.sessionId)
      } catch (error) {
        if (!(error instanceof AppError)) throw error
        if (CONVERSATION_REFUSALS.has(error.code)) return null
        if (requiredModel && error.code === 'model_not_offered') continue
        skipped.push({ label: instance.label, reason: error.message })
      }
    }
  }
  if (reason !== 'quota')
    await agentConversations().updateOne(
      { sessionId: conversation.sessionId },
      {
        $push: pushTimelineEvent({
          kind: 'runtime_fallback_stopped',
          at: new Date(),
          actorId: userId,
          skipped,
        }),
      },
    )

  return null
}

/**
 * Before a turn: moves a conversation whose agent is unreachable or low on
 * usage down its fallback list. `actorId` sends the turn; `claimed`
 * says the caller holds the session's run claim. Never throws; a failed
 * fallback leaves it where it is.
 */
export async function fallBackBeforeTurn<T extends AgentConversation | null>(
  conversation: T,
  actorId: string,
  claimed = false,
): Promise<T | AgentConversation> {
  if (!placed(conversation)) return conversation
  try {
    const list = await fallbackList(conversation)

    if (!list.length) return conversation
    const reason = await beforeTurnReason(conversation)

    return (
      (reason && (await fallBack(conversation, list, reason, { actorId, claimed }))) || conversation
    )
  } catch (error) {
    logError('agent.runtime_fallback.error', error, { session_id: conversation.sessionId })

    return conversation
  }
}

/** fallBackBeforeTurn for a claimed session; true when the conversation moved. */
export const movedToFallback = async (conversation: AgentConversation, actorId: string) =>
  (await fallBackBeforeTurn(conversation, actorId, true)).runtimeId !== conversation.runtimeId

async function beforeTurnReason(conversation: Conversation): Promise<RuntimeFallbackReason | null> {
  const current = (await listRuntimeInstances(conversation.teamId, conversation.userId)).filter(
    (instance) => instance.id === conversation.runtimeId,
  )

  try {
    await resolveConversationChatRuntime(conversation.teamId, conversation, {
      userId: conversation.userId,
    })
  } catch (error) {
    // Any other refusal is the turn's to report when it resolves its runtime.
    return runtimeFailed(error) && !current[0]?.local?.box ? 'offline' : null
  }
  const [quota] = await listRuntimeQuotas(current)

  return lowOnUsage(quotaSpentByTurn(quota, conversation)) ? 'quota' : null
}

/**
 * After a turn failed because of its agent: records the failure and moves the
 * conversation down the list, so the next attempt runs elsewhere. Called while
 * the failed run still holds the session's claim. Never throws. True when the
 * request to go on with a cut turn was handed to the new agent.
 */
export async function fallBackAfterFailure(
  sessionId: string,
  error: unknown,
  actorId: string,
): Promise<boolean> {
  if (!runtimeFailed(error)) return false
  try {
    const conversation = await getConversationBySessionId(sessionId)

    if (!placed(conversation)) return false
    const list = await fallbackList(conversation)

    const cause = turnFailureCause(error)
    // The runtime itself refused the turn (offline, signed out), not the provider.
    const unreachable = error instanceof AppError && (cause === 'offline' || cause === 'auth')

    if (!list.length || (unreachable && (await onBox(conversation)))) return false
    const runtimeFallback = {
      failed: [...new Set([...recentlyFailed(conversation), conversation.runtimeId])],
      at: new Date(),
    }

    await agentConversations().updateOne({ sessionId }, { $set: { runtimeFallback } })
    const moved = await fallBack({ ...conversation, runtimeFallback }, list, 'failure', {
      actorId,
      claimed: true,
    })

    // A cut turn already waits in the queue with its own request to go on (limit-continuation):
    // that one goes to the new agent, and no second one is sent.
    const handed = Boolean(moved) && (await endUsageWait(conversation))
    // The owner's interrupted turn goes on by itself on the agent it moved to. It runs as
    // the owner, so a teammate's failed turn is left for them to send again. One that had acted
    // waits to be asked, unless it ran out of usage, which has its own rule (limit-continuation).
    const asks = turnActed(error) && cause !== 'usage_limit'

    if (moved && actorId === conversation.userId && !asks && !handed)
      continueOn(conversation, moved)

    return handed
  } catch (fallbackError) {
    logError('agent.runtime_fallback.error', fallbackError, { session_id: sessionId })

    return false
  }
}
