// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { notebookMemberKey } from '@/lib/agent/db/participants'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { isTimeZone, parseDueAt } from '@/lib/agent/reminder-time'
import { CHECK_REMINDER_PREFIX, reminders } from '@/lib/agent/reminders'
import { byCodeUnit } from '@/lib/agent/sort-order'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { isHiddenSession } from '@/lib/identity/token-team-scope'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { groupBotPause, groupBotPauseField } from '../group-bot-pause/state'

import type { AgentConversation } from '@/lib/agent/db'
import type { Reminder } from '@/lib/agent/reminders'
import type { Filter } from 'mongodb'

export type QuestionSchedule = {
  agentId: string
  /** A person or Agent who left and rejoined is a different membership. */
  authorEpoch?: number
  agentEpoch?: number
  pauseVersion?: string
  audience: string
  retryAt: Date
}

type Scope = Pick<Reminder, 'teamId' | 'sessionId' | 'userId'>
type GroupTarget = { chat: AgentConversation; agent: AgentConversation }
type Failure = 'group_changed' | 'agent_changed' | 'agent_paused'

export const questionRequest = z.strictObject({
  agentId: z.string().min(1).max(160),
  text: z.string().trim().min(1).max(2000),
  dueAt: z.string().max(80),
  timeZone: z.string().max(80),
  requestId: z.uuid(),
  teamId: z.string().optional(),
})

export const questionEnabled = () => config.mexericaGroupQuestions

/** Remains outside the ordinary reminder sweep even during a rolling rollback. */
const parkedForOlderServers = new Date('9999-01-01T00:00:00.000Z')

export async function groupChat(scope: Scope): Promise<AgentConversation | null> {
  const chat = await getConversationBySessionId(scope.sessionId)

  if (
    !chat?.group ||
    chat.kind !== 'channel' ||
    chat.teamId !== scope.teamId ||
    chat.archivedAt ||
    chat.external ||
    chat.externalBotDirectLink ||
    chat.externalBotPrivateRoom ||
    isHiddenSession(scope.sessionId) ||
    (chat.userId !== scope.userId && !chat.participantIds?.includes(scope.userId)) ||
    !(await getTeamMembership(scope.userId, scope.teamId)) ||
    !(await canReplyIn(chat, scope.userId))
  )
    return null

  return chat
}

const authorEpoch = (chat: AgentConversation, userId: string) =>
  chat.notebookEpochs?.[notebookMemberKey('person', userId)]

const agentEpoch = (chat: AgentConversation, agentId: string) =>
  chat.notebookEpochs?.[notebookMemberKey('bot', agentId)]

function audienceOf(chat: AgentConversation) {
  const audience = [
    chat.userId,
    chat.generalAccess ?? null,
    [...(chat.participantIds ?? [])].sort(byCodeUnit),
    [...(chat.agentSessionIds ?? [])].sort(byCodeUnit),
    [...(chat.guestAgentIds ?? [])].sort(byCodeUnit),
  ]

  return createHash('sha256').update(JSON.stringify(audience)).digest('hex')
}

export async function groupTarget(
  scope: Scope,
  agentId: string,
  baseline?: QuestionSchedule,
): Promise<GroupTarget | Failure> {
  const chat = await groupChat(scope)

  if (
    !chat ||
    (baseline &&
      ((baseline.authorEpoch ?? undefined) !== authorEpoch(chat, scope.userId) ||
        baseline.audience !== audienceOf(chat)))
  )
    return 'group_changed'
  if (
    !chat.agentSessionIds?.includes(agentId) ||
    chat.guestAgentIds?.includes(agentId) ||
    (baseline && (baseline.agentEpoch ?? undefined) !== agentEpoch(chat, agentId)) ||
    isHiddenSession(agentId)
  )
    return 'agent_changed'
  const pause = groupBotPause(chat, agentId)

  if (pause?.paused || (baseline && (baseline.pauseVersion ?? undefined) !== pause?.version))
    return 'agent_paused'
  const agent = await getConversationBySessionId(agentId)

  if (
    !agent ||
    agent.kind === 'channel' ||
    agent.teamId !== scope.teamId ||
    agent.archivedAt ||
    !(await getTeamMembership(agent.userId, scope.teamId))
  )
    return 'agent_changed'

  return { chat, agent }
}

/** The transcript write observes the same group membership and pause in its transaction. */
export function questionRoomGuard(
  scope: Scope,
  chat: AgentConversation,
  question: QuestionSchedule,
): Filter<AgentConversation> {
  const epoch = (value: number | undefined) => value ?? { $exists: false }

  return {
    teamId: scope.teamId,
    kind: 'channel',
    group: true,
    archivedAt: { $exists: false },
    external: { $exists: false },
    externalBotDirectLink: { $exists: false },
    externalBotPrivateRoom: { $ne: true },
    generalAccess: chat.generalAccess ?? { $exists: false },
    agentSessionIds: chat.agentSessionIds!,
    guestAgentIds: chat.guestAgentIds ?? { $exists: false },
    participantIds: chat.participantIds ?? { $exists: false },
    ['notebookEpochs.' + notebookMemberKey('person', scope.userId)]: epoch(question.authorEpoch),
    ['notebookEpochs.' + notebookMemberKey('bot', question.agentId)]: epoch(question.agentEpoch),
    [groupBotPauseField(question.agentId) + '.paused']: { $exists: false },
    [groupBotPauseField(question.agentId) + '.version']: question.pauseVersion ?? {
      $exists: false,
    },
  }
}

export async function scheduleQuestion(
  scope: Scope,
  input: z.infer<typeof questionRequest>,
  now = new Date(),
) {
  const dueAt = isTimeZone(input.timeZone) && parseDueAt(input.dueAt, input.timeZone)

  if (!dueAt || dueAt <= now)
    throw new AppError(400, 'invalid_request', 'Choose a valid future date and time')
  const target = await groupTarget(scope, input.agentId)

  if (typeof target === 'string')
    throw new AppError(409, target, 'Check access to the group and the selected agent')

  const authorMembership = authorEpoch(target.chat, scope.userId)
  const agentMembership = agentEpoch(target.chat, target.agent.sessionId)
  const pauseVersion = groupBotPause(target.chat, target.agent.sessionId)?.version
  const dedupeKey = CHECK_REMINDER_PREFIX + 'group-' + input.requestId
  const row: Reminder = {
    ...scope,
    _id: new ObjectId(),
    text: input.text,
    dueAt,
    timeZone: input.timeZone,
    dedupeKey,
    status: 'pending',
    attempts: 0,
    nextAttemptAt: parkedForOlderServers,
    createdAt: now,
    groupQuestion: {
      agentId: target.agent.sessionId,
      ...(authorMembership === undefined ? {} : { authorEpoch: authorMembership }),
      ...(agentMembership === undefined ? {} : { agentEpoch: agentMembership }),
      ...(pauseVersion === undefined ? {} : { pauseVersion }),
      audience: audienceOf(target.chat),
      retryAt: dueAt,
    },
  }

  try {
    await reminders().insertOne(row)

    return row
  } catch (error) {
    if (!isDuplicateKey(error)) throw error
    const same = await reminders().findOne({
      ...scope,
      dedupeKey,
      'groupQuestion.agentId': input.agentId,
    })

    if (!same || same.text !== row.text || same.dueAt.getTime() !== row.dueAt.getTime())
      throw new AppError(409, 'dedupe_key_in_use', 'This question has changed')

    return same
  }
}

async function assertGroup(scope: Scope) {
  if (!(await groupChat(scope))) throw new AppError(404, 'not_found', 'Group unavailable')
}

export async function listGroupQuestions(scope: Scope) {
  await assertGroup(scope)
  const rows = { ...scope, groupQuestion: { $exists: true } } as const
  const [pending, past] = await Promise.all([
    reminders()
      .find({ ...rows, status: 'pending' })
      .sort({ dueAt: 1 })
      .toArray(),
    reminders()
      .find({ ...rows, status: { $ne: 'pending' } })
      .sort({ dueAt: -1 })
      .limit(50)
      .toArray(),
  ])

  return [...pending, ...past]
}

export async function cancelGroupQuestion(scope: Scope, id: string) {
  await assertGroup(scope)
  if (!ObjectId.isValid(id)) throw new AppError(404, 'not_found', 'Scheduled question not found')
  const cancelled = await reminders().findOneAndUpdate(
    {
      ...scope,
      _id: new ObjectId(id),
      groupQuestion: { $exists: true },
      status: 'pending',
      attempts: 0,
    },
    { $set: { status: 'cancelled' } },
    { returnDocument: 'after' },
  )

  if (!cancelled)
    throw new AppError(
      409,
      'reminder_not_cancellable',
      'This question already started or was removed',
    )

  return cancelled
}
