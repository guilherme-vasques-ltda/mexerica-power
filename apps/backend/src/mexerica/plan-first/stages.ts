// How a plan goes from asked to approved. Each step is one conditional write, so two clicks, or two
// servers, approve a plan once.
import { agentConversations } from '@/lib/agent/db'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { closeMovedSession } from '@/lib/claude-code-preview/conversation-runtime-move'
import { isEmptyTurnText } from '@/lib/claude-code-preview/empty-turn'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'

import { planFirstOf } from './state'

import type { AgentConversation } from '@/lib/agent/db'

type Owned = { sessionId: string; teamId: string; userId: string }

export const planNotHeld = () =>
  new AppError(409, 'plan_first_unavailable', 'This request could not be held. Nothing ran.')

/** Set with the task's folder, before its first session exists. Refused, nothing starts. */
export async function startPlanFirst(
  owned: Owned,
  folders: { copy: string; source: string; runtimeId: string },
): Promise<void> {
  const { matchedCount } = await agentConversations().updateOne(
    { ...owned, mexericaPlanFirst: { $exists: false }, claudeCodePreview: { $exists: false } },
    {
      $set: {
        workspace: { kind: 'folder', path: folders.copy, runtimeId: folders.runtimeId },
        mexericaPlanFirst: { stage: 'planning', version: 1, source: folders.source },
      },
    },
  )

  if (matchedCount) return
  const already = await agentConversations().findOne({
    ...owned,
    'mexericaPlanFirst.source': folders.source,
    'workspace.path': folders.copy,
  })

  if (!already) throw planNotHeld()
}

/**
 * Any turn that starts while a plan waits may write another one, so the version goes up and an
 * approval of the plan already read is refused. Only a person's message reopens an abandoned one.
 */
export async function askPlanAgain(sessionId: string, byPerson: boolean): Promise<boolean> {
  if (!(await planFirstOf(sessionId))) return false
  const { modifiedCount } = await agentConversations().updateOne(
    {
      sessionId,
      'mexericaPlanFirst.stage': { $in: byPerson ? ['waiting', 'abandoned'] : ['waiting'] },
    },
    { $set: { 'mexericaPlanFirst.stage': 'planning' }, $inc: { 'mexericaPlanFirst.version': 1 } },
  )

  return modifiedCount > 0
}

/** An answer to approve: not silence, nor the one-line failure the runtime writes in its place. */
export const isPlan = (text: string): boolean =>
  !isEmptyTurnText(text) && !/^⚠️?[^\n]*$/u.test(text.trim())

export async function planReady(sessionId: string): Promise<void> {
  if (!(await planFirstOf(sessionId))) return
  await agentConversations().updateOne(
    { sessionId, 'mexericaPlanFirst.stage': 'planning' },
    { $set: { 'mexericaPlanFirst.stage': 'waiting' } },
  )
}

const settled = () =>
  new AppError(409, 'plan_first_changed', 'The plan changed or was already decided. Read it again.')

/**
 * The approved work runs in the project's own folder and in a new session: the lock belongs to the
 * session the plan was made in, which is closed.
 */
export async function approvePlan(
  conversation: AgentConversation & { teamId: string },
  version: number,
): Promise<void> {
  const { sessionId, teamId, userId, workspace, mexericaPlanFirst: plan } = conversation

  if (!workspace || !plan?.source) throw settled()
  const pick = conversation.claudeCodePreview
    ? storedPick(conversation.claudeCodePreview, conversation.agentRuntime)
    : undefined
  const { matchedCount } = await updateConversationSettings(
    {
      sessionId,
      teamId,
      userId,
      'mexericaPlanFirst.stage': 'waiting',
      'mexericaPlanFirst.version': version,
    },
    {
      $set: {
        'mexericaPlanFirst.stage': 'approved',
        workspace: { ...workspace, path: plan.source },
        ...(pick && { initialSessionConfig: pick }),
      },
      $unset: { claudeCodePreview: '', claudeCodePreviewContext: '' },
    },
    { actorId: userId, via: 'session_start' },
  )

  if (!matchedCount) throw settled()
  closeMovedSession(teamId, sessionId)
}

export async function abandonPlan(owned: Owned, version: number): Promise<void> {
  const { modifiedCount } = await agentConversations().updateOne(
    {
      ...owned,
      'mexericaPlanFirst.stage': 'waiting',
      'mexericaPlanFirst.version': version,
    },
    { $set: { 'mexericaPlanFirst.stage': 'abandoned' } },
  )

  if (!modifiedCount) throw settled()
}
