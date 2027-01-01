// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import type { QuestionSchedule } from '@/mexerica/group-questions/schedule'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { agentWrittenMark } from '@/mexerica/own-request/agent-written'
import {
  isHiddenSession,
  tokenTeamFilter,
  withoutHiddenSessions,
} from '@/lib/identity/token-team-scope'

import { getConversationBySessionId } from './db'
import { isTimeZone, parseDueAt } from './reminder-time'

export type ReminderStatus =
  'pending' | 'dispatched' | 'delivered' | 'failed' | 'unconfirmed' | 'cancelled'

/**
 * `text` is written for its owner to read. `task` is work a Bot must carry out and confirm.
 * `alarm` only wakes a Bot with a turn: handing it over is all that is asked, nothing to confirm.
 */
export type ReminderKind = 'text' | 'task' | 'alarm'

/**
 * One occurrence of a one-time reminder. `_id` is its stable identity: the transcript message
 * id derives from it, so every attempt writes the same message.
 */
export type Reminder = {
  _id: ObjectId
  userId: string
  teamId: string
  /** The conversation the reminder is saved into. */
  sessionId: string
  text: string
  dueAt: Date
  timeZone: string
  /** Absent on a plain reminder. */
  kind?: ReminderKind
  /** Who scheduled a task: its owner, or the conversation itself with its own token. */
  createdBy?: 'owner' | 'conversation'
  /** Mexerica: the conversation scheduled it in a turn its owner did not ask for. */
  askedByOthers?: true
  /** Mexerica: an Agent wrote it with its person's access, or in a turn that followed such words. */
  agentWritten?: true
  groupQuestion?: QuestionSchedule
  status: ReminderStatus
  /** When a `task` was accepted by its conversation. It is never dispatched again. */
  dispatchedAt?: Date
  /** Attempts claimed so far, including one a crash cut short. */
  attempts: number
  /** Due time, then the end of a claim or backoff: the earliest the next attempt may start. */
  nextAttemptAt: Date
  /** Idempotency key of the create call, so a retried create does not make a second reminder. */
  dedupeKey?: string
  lastError?: string
  /** Set once the reminder is saved where its owner reads it. Nothing else sets it. */
  ackedAt?: Date
  /** Mexerica (MEP-1207): true when a loop's scheduled gate skipped waking the Bot (0 tokens). */
  skippedByGate?: boolean
  failedAt?: Date
  failureReason?: string
  /** Set once the owner's failure notice is in their conversation. */
  noticedAt?: Date
  noticeClaimUntil?: Date
  createdAt: Date
}

export const reminders = () => db().collection<Reminder>('agent_reminders')

export async function setupReminderIndexes(): Promise<void> {
  await reminders().createIndex(
    { status: 1, nextAttemptAt: 1 },
    { name: 'reminder_status_next_attempt' },
  )
  await reminders().createIndex(
    { status: 1, 'groupQuestion.retryAt': 1 },
    {
      name: 'scheduled_group_question',
      partialFilterExpression: { 'groupQuestion.retryAt': { $exists: true } },
    },
  )
  await reminders().createIndex({ userId: 1, createdAt: -1 }, { name: 'reminder_user_created' })
  await reminders().createIndex(
    { userId: 1, dedupeKey: 1 },
    {
      name: 'reminder_user_dedupe',
      unique: true,
      partialFilterExpression: { dedupeKey: { $type: 'string' } },
    },
  )
  // Alarms a to-do note made before `alarm` existed were `task`s nobody confirms: wake the
  // ones still due, and settle the ones that rang, so no old alarm is reported as unconfirmed.
  const oldAlarm = { kind: 'task' as const, dedupeKey: { $regex: '^todo-' } }

  await reminders().updateMany({ ...oldAlarm, status: 'pending' }, { $set: { kind: 'alarm' } })
  await reminders().updateMany(
    { ...oldAlarm, status: { $in: ['dispatched', 'unconfirmed'] } },
    {
      $set: { kind: 'alarm', status: 'delivered', ackedAt: new Date() },
      $unset: { failureReason: '', failedAt: '' },
    },
  )
}

const MAX_TEXT = 2000

/** Mexerica (MEP-1554): reminders that are the clock of a one-time check. Only its own screen reaches them. */
export const CHECK_REMINDER_PREFIX = 'mexerica-once-'
const notACheck = { dedupeKey: { $not: new RegExp(`^${CHECK_REMINDER_PREFIX}`) } }

type CreateReminder = {
  userId: string
  teamId?: string
  /** Omit it when `callerSessionId` is set: the conversation is the caller's own. */
  sessionId?: string
  text: string
  dueAt: string
  timeZone?: string
  dedupeKey?: string
  kind?: ReminderKind
  /** The authenticated conversation when an agent is the caller. It may only act on itself. */
  callerSessionId?: string
  /** Mexerica (MEP-1791): room for a text the server itself wrote. A request never sets it. */
  maxText?: number
  /** Mexerica (MEP-1791): the server knows the words are not the owner's. A request never sets it. */
  askedByOthers?: true
  /** Mexerica (MEP-3041): known by the server. Without it, who is asking now decides. */
  agentWritten?: boolean
}

/** Who is asking: the owner, narrowed to one conversation when an agent conversation is. */
export type ReminderScope = { userId: string; sessionId?: string }

/** The conversation must be the caller's own, in a team they belong to. */
export async function ownConversation(userId: string, sessionId: string, teamId?: string) {
  const conversation = await getConversationBySessionId(sessionId)

  if (
    !conversation ||
    isHiddenSession(sessionId) ||
    conversation.external ||
    conversation.userId !== userId ||
    !conversation.teamId ||
    (teamId && conversation.teamId !== teamId) ||
    conversation.archivedAt ||
    !(await getTeamMembership(userId, conversation.teamId))
  )
    return null

  return { ...conversation, teamId: conversation.teamId }
}

export async function createReminder(
  input: CreateReminder,
  now = new Date(),
): Promise<{ reminder: Reminder; created: boolean }> {
  const text = input.text.trim()
  const maxText = input.maxText ?? MAX_TEXT

  if (!text || text.length > maxText)
    throw new AppError(400, 'invalid_request', `text must be 1-${String(maxText)} characters`)
  if (input.timeZone && !isTimeZone(input.timeZone))
    throw new AppError(400, 'invalid_request', 'timeZone must be an IANA time zone name')
  const dueAt = parseDueAt(input.dueAt, input.timeZone)

  if (!dueAt)
    throw new AppError(
      400,
      'invalid_request',
      'dueAt must be an ISO time with Z or an offset, or a local time (2026-11-21T09:00) with timeZone',
    )
  if (dueAt.getTime() <= now.getTime())
    throw new AppError(400, 'invalid_request', 'dueAt must be in the future')
  const sessionId = input.callerSessionId ?? input.sessionId

  if (!sessionId) throw new AppError(400, 'invalid_request', 'sessionId is required')
  if (input.sessionId && input.sessionId !== sessionId)
    throw new AppError(
      403,
      'reminder_session_out_of_scope',
      'A conversation can only set reminders in itself',
    )
  const conversation = await ownConversation(input.userId, sessionId, input.teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  const { askedByOwner } = await import('@/mexerica/chrome-extension/asker')
  const { agentWroteNow } = await import('@/mexerica/chrome-extension/agent-wrote')
  const askedByOthers =
    input.askedByOthers ||
    (Boolean(input.callerSessionId) && !(await askedByOwner({ userId: input.userId, sessionId })))
  const agentWritten =
    input.agentWritten ??
    (input.callerSessionId ? await agentWroteNow(sessionId) : 'agentWritten' in agentWrittenMark())
  const reminder: Reminder = {
    _id: new ObjectId(),
    userId: input.userId,
    teamId: conversation.teamId,
    sessionId,
    text,
    dueAt,
    timeZone: input.timeZone ?? 'UTC',
    ...(input.kind === 'task' || input.kind === 'alarm'
      ? {
          kind: input.kind,
          createdBy: input.callerSessionId ? ('conversation' as const) : ('owner' as const),
          ...(askedByOthers ? { askedByOthers: true as const } : {}),
          ...(agentWritten ? { agentWritten: true as const } : {}),
        }
      : {}),
    status: 'pending',
    attempts: 0,
    nextAttemptAt: dueAt,
    ...(input.dedupeKey ? { dedupeKey: input.dedupeKey } : {}),
    createdAt: now,
  }

  try {
    await reminders().insertOne(reminder)

    return { reminder, created: true }
  } catch (error) {
    const tokenTeam = tokenTeamFilter(undefined)
    const existing = input.dedupeKey
      ? await reminders().findOne({
          userId: input.userId,
          dedupeKey: input.dedupeKey,
          ...(tokenTeam ? { teamId: tokenTeam } : {}),
          ...(input.callerSessionId ? { sessionId: input.callerSessionId } : {}),
        })
      : null

    // The key belongs to a reminder this token or conversation may not see.
    if (
      !existing &&
      (tokenTeam || input.callerSessionId) &&
      (error as { code?: unknown }).code === 11000
    )
      throw new AppError(409, 'dedupe_key_in_use', 'dedupeKey is already in use; choose another')
    if (!existing) throw error

    return { reminder: existing, created: false }
  }
}

export async function listReminders(
  scope: ReminderScope,
  filter: { teamId?: string; sessionId?: string; status?: ReminderStatus },
): Promise<Reminder[]> {
  return reminders()
    .find({
      ...notACheck,
      userId: scope.userId,
      ...withoutHiddenSessions(),
      ...(filter.teamId ? { teamId: filter.teamId } : {}),
      // An agent conversation sees only its own, whatever it asks for.
      ...(scope.sessionId
        ? { sessionId: scope.sessionId }
        : filter.sessionId
          ? { sessionId: filter.sessionId }
          : {}),
      ...(filter.status ? { status: filter.status } : {}),
    })
    .sort({ dueAt: -1 })
    .limit(200)
    .toArray()
}

export async function getReminder(scope: ReminderScope, id: string): Promise<Reminder> {
  const tokenTeam = tokenTeamFilter(undefined)
  const found = ObjectId.isValid(id)
    ? await reminders().findOne({
        ...notACheck,
        _id: new ObjectId(id),
        userId: scope.userId,
        ...(tokenTeam ? { teamId: tokenTeam } : {}),
        ...withoutHiddenSessions(),
        ...(scope.sessionId ? { sessionId: scope.sessionId } : {}),
      })
    : null

  if (!found) throw new AppError(404, 'not_found', 'Reminder not found')

  return found
}

/** Only a reminder no delivery attempt has claimed yet can be cancelled, so cancelling never races a write. */
export async function cancelReminder(scope: ReminderScope, id: string): Promise<Reminder> {
  const existing = await getReminder(scope, id)
  const cancelled = await reminders().findOneAndUpdate(
    { _id: existing._id, userId: scope.userId, status: 'pending', attempts: 0 },
    { $set: { status: 'cancelled' } },
    { returnDocument: 'after' },
  )

  if (!cancelled)
    throw new AppError(409, 'reminder_not_cancellable', `Reminder is ${existing.status}`)

  return cancelled
}
