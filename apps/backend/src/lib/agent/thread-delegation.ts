// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, randomUUID } from 'node:crypto'

import { isBergaStep } from '@/mexerica/berga/step-key'
import { helperReadGrants } from '@/mexerica/plugins/private-history'
import { projectWorkOf } from '@/mexerica/projects/bot-marker'
import { assertRoomBelow } from '@/mexerica/reserved-bots/boundary'
import { stopPointsForJob } from '@/mexerica/stop-points/job'
import { inheritSettings, notAppliedOf, recordWorkRequest } from '@/mexerica/work-executor/request'

import { getSessionBypass, initializeSessionBypass } from './auto-mode/store'
import { normalizeConversationTriggerRun } from './conversation-trigger-run'
import {
  agentConversations,
  getConversationBySessionId,
  setConversationArchived,
  upsertConversationShell,
} from './db'
import { delegationThreadId } from './delegation-thread-id'

import type { AgentConversation } from './db'
import type { ThreadActor } from './thread-bridge'
import type { ThreadModelPick } from './thread-runtime'
import type { ReviewerPick } from '@/mexerica/berga/reviewer-pick'

export async function prepareThread(
  actor: ThreadActor,
  source: AgentConversation,
  prompt: string,
  title: string,
  pick: ThreadModelPick & {
    runtimeId?: string
    requestId?: string
    stopPoints?: string[]
    requiredReviewer?: ReviewerPick
  },
) {
  // Mexerica (MEP-1574): a Task is not made so deep inside a reserved Bot that its boundary cannot be checked.
  await assertRoomBelow(actor.sessionId)
  const { assertThreadRuntime } = await import('./thread-runtime')
  const runtime = await assertThreadRuntime(actor, pick.runtimeId)
  const threadId = pick.requestId ? delegationThreadId(actor, pick.requestId) : randomUUID()
  const messageId = pick.requestId ? `delegation-${threadId}` : randomUUID()
  const delegation = pick.requestId
    ? {
        requestId: pick.requestId,
        ...(pick.requiredReviewer ? { requiredReviewer: pick.requiredReviewer } : {}),
        promptHash: createHash('sha256').update(prompt).digest('hex'),
      }
    : undefined
  const { getActiveAgentRunForSession, readRunChannels } = await import('./run-store')
  // The specialist can be answering another channel. Its current audience did not ask for this Task.
  const privateStep = isBergaStep(pick.requestId)
  const active = !privateStep && (await getActiveAgentRunForSession(actor.userId, actor.sessionId))
  const originChannelIds = active ? await readRunChannels(actor.userId, active.streamId) : []
  // A Trigger run's threads are part of that run: Chats lists none of them.
  const trigger = normalizeConversationTriggerRun(source.metadata)

  const { isNew } = await upsertConversationShell({
    sessionId: threadId,
    userId: actor.userId,
    teamId: actor.teamId,
    title,
    titleChosen: true,
    firstMessage: prompt,
    locale: actor.locale,
    source: 'agent.thread',
    agentRuntime: runtime?.provider ?? source.agentRuntime,
    runtimeId: runtime?.id ?? source.runtimeId,
    runtimeLabel: runtime?.label ?? source.runtimeLabel,
    parentSessionId: actor.sessionId,
    delegation,
    originChannelIds,
    // Mexerica (MEP-1783): written with the job itself, so it never starts without them.
    jobStopPoints: stopPointsForJob(source, pick.stopPoints),
    // Mexerica: a Bot that read plugin data passes none of its old readers on (MEP-1968).
    parentGrants: privateStep ? { generalAccess: 'none' } : await helperReadGrants(source),
    workspace: source.workspace,
    ...projectWorkOf(source),
    ...(trigger ? { trigger } : {}),
  })

  if (delegation && !isNew) {
    const existing = await getConversationBySessionId(threadId)

    if (
      !existing ||
      existing.userId !== actor.userId ||
      existing.teamId !== actor.teamId ||
      existing.parentSessionId !== actor.sessionId ||
      existing.archivedAt ||
      existing.delegation?.requestId !== delegation.requestId ||
      existing.delegation.promptHash !== delegation.promptHash ||
      existing.delegation.requiredReviewer?.modelId !== delegation.requiredReviewer?.modelId ||
      existing.delegation.requiredReviewer?.runtimeId !== delegation.requiredReviewer?.runtimeId
    )
      throw new Error(
        'This requestId already identifies different or archived work. Read the existing Task before delegating again.',
      )
    if (!existing.delegation.ready)
      throw new Error(
        'This Task is still preparing or its preparation was interrupted. Inspect the existing Task before retrying; do not create duplicate work.',
      )

    return { threadId, messageId, notApplied: notAppliedOf(existing.mexericaWorkRequest) }
  }
  // A thread runs in its parent's permission mode, as a hand-opened chat in the user's pick.
  await initializeSessionBypass(
    threadId,
    actor.userId,
    !privateStep && (await getSessionBypass(actor.sessionId, actor.userId)),
  )
  const { currentPick, setThreadModel } = await import('./thread-runtime')
  // With nothing picked, a thread on its parent's agent starts on the parent's model.
  const inherits =
    !pick.model && !pick.effort && !pick.fast && (!runtime || runtime.id === source.runtimeId)

  const by = {
    actorId: actor.userId,
    agentSessionId: actor.sessionId,
    via: 'create_thread' as const,
  }

  const thread = { sessionId: threadId, userId: actor.userId, teamId: actor.teamId }
  const asked = {
    runtimeId: runtime?.id ?? source.runtimeId,
    runtimeLabel: runtime?.label ?? source.runtimeLabel,
    agentChosen: Boolean(pick.runtimeId),
  }
  let notApplied: ReturnType<typeof notAppliedOf> = []

  if (inherits) {
    const parent = currentPick(source)

    notApplied = await inheritSettings(parent, (setting) =>
      setThreadModel(threadId, actor.userId, setting, by),
    )
    await recordWorkRequest(thread, asked, parent, 'inherited', notApplied)
  } else {
    try {
      await setThreadModel(threadId, actor.userId, pick, by)
    } catch (error) {
      // Nothing ran yet; a refused pick hides the unused conversation.
      await setConversationArchived(threadId, true, {
        source: 'create_thread',
        userId: actor.userId,
        agentSessionId: actor.sessionId,
      })
      throw error
    }
    await recordWorkRequest(thread, asked, pick, 'chosen')
  }
  if (delegation)
    await agentConversations().updateOne(
      { sessionId: threadId, userId: actor.userId, teamId: actor.teamId },
      { $set: { 'delegation.ready': true } },
    )

  return { threadId, messageId, notApplied }
}
