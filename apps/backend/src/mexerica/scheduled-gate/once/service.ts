// One-time checks (MEP-1554): schedule, propose, accept, cancel and list. Only the person who owns
// the conversation schedules or accepts; a Bot's request is a proposal that nothing runs.
import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import {
  CHECK_REMINDER_PREFIX,
  createReminder,
  ownConversation,
  reminders,
} from '@/lib/agent/reminders'
import { assertCanCreateTrigger } from '@/lib/agent/trigger-access'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { assertReadsDestinationPrivate } from '../reads/destination'
import { liveReadsPort } from '../reads/reader'
import { evaluateSteps } from '../reads/steps'
import { parseScheduledGate } from '../validate'

import {
  assertLead,
  KEPT_AFTER_DUE_MS,
  MAX_OPEN_PER_CONVERSATION,
  MAX_OPEN_PER_PERSON,
  planCheck,
  runLimit,
} from './policy'
import { scheduledChecks } from './store'

import type { ScheduledGate } from '../types'
import type { ScheduledCheck } from './store'

export type CheckOwner = { userId: string; teamId: string }

export type CheckRequest = { label: unknown; dueAt: unknown; check: unknown }

/** All the reminder says: the label stays in the check, out of reach of the reminders' own routes. */
const REMINDER_TEXT = 'One-time check'

const OPEN = ['proposed', 'scheduled', 'running'] as const

const conflict = () =>
  new AppError(409, 'scheduled_check_changed', 'This check already ran, changed or was cancelled')

/** Closes what can no longer run: proposals nobody accepted, checks whose reminder ended without them. */
async function tidy(owner: CheckOwner, now: Date): Promise<void> {
  await scheduledChecks().updateMany(
    { ...owner, status: 'proposed', dueAt: { $lte: now } },
    { $set: { status: 'expired', updatedAt: now } },
  )
  const waiting = await scheduledChecks()
    .find({ ...owner, status: 'scheduled' }, { projection: { reminderId: 1 } })
    .toArray()
  const ids = waiting.flatMap((row) => (row.reminderId ? [new ObjectId(row.reminderId)] : []))

  if (ids.length === 0) return
  // A check leaves `scheduled` before its reminder is closed; only a server that does not know
  // checks closes the reminder first.
  const closed = await reminders()
    .find({ _id: { $in: ids }, status: { $ne: 'pending' } }, { projection: { _id: 1 } })
    .toArray()

  if (closed.length > 0)
    await scheduledChecks().updateMany(
      {
        ...owner,
        status: 'scheduled',
        reminderId: { $in: closed.map((row) => row._id.toHexString()) },
      },
      { $set: { status: 'expired', updatedAt: now } },
    )
}

/** One the sweep already claimed is left to it: it finds the check cancelled and settles itself. */
const dropReminder = (reminderId: string) =>
  reminders().updateOne(
    { _id: new ObjectId(reminderId), status: 'pending', attempts: 0 },
    { $set: { status: 'cancelled' } },
  )

async function assertRoom(owner: CheckOwner, sessionId: string): Promise<void> {
  const open = { ...owner, status: { $in: [...OPEN] } }
  const [forConversation, forPerson] = await Promise.all([
    scheduledChecks().countDocuments({ ...open, sessionId }),
    scheduledChecks().countDocuments(open),
  ])

  if (forConversation >= MAX_OPEN_PER_CONVERSATION || forPerson >= MAX_OPEN_PER_PERSON)
    throw new AppError(
      409,
      'scheduled_check_limit',
      `At most ${String(MAX_OPEN_PER_CONVERSATION)} open checks per conversation and ${String(MAX_OPEN_PER_PERSON)} per person; cancel one first`,
    )
}

function parseCheck(raw: unknown, owner: CheckOwner, agentCaller: boolean): ScheduledGate {
  if (agentCaller && (raw as { kind?: unknown } | null)?.kind !== 'http')
    throw new AppError(403, 'gate_owner_consent_required', 'A Bot can only propose an http check')
  const gate = parseScheduledGate(
    raw,
    { userId: owner.userId, ...(agentCaller ? { agentCaller: true } : {}) },
    owner.userId,
    { allowReads: true, httpGatesEnabled: config.mexericaScheduledChecks },
  )

  return gate.kind === 'reads' ? gate : { ...gate, timeoutMs: runLimit(gate.timeoutMs) }
}

/** Puts the check in the reminders under its owner's consent. Only a `proposed` row can be armed, once. */
async function arm(row: ScheduledCheck, now: Date): Promise<ScheduledCheck> {
  assertLead(row.dueAt, now)
  const { reminder } = await createReminder(
    {
      userId: row.userId,
      teamId: row.teamId,
      sessionId: row.sessionId,
      text: REMINDER_TEXT,
      dueAt: row.dueAt.toISOString(),
      dedupeKey: `${CHECK_REMINDER_PREFIX}${row._id.toHexString()}-${randomUUID()}`,
    },
    now,
  )
  const reminderId = reminder._id.toHexString()
  const armed = await scheduledChecks().findOneAndUpdate(
    { _id: row._id, status: 'proposed' },
    {
      $set: {
        status: 'scheduled',
        reminderId,
        consent: { approvedBy: row.userId, approvedAt: now },
        updatedAt: now,
      },
    },
    { returnDocument: 'after' },
  )

  if (armed) {
    logEvent('info', 'mexerica.scheduled_check.scheduled', { check_id: row._id.toHexString() })

    return armed
  }
  await dropReminder(reminderId)
  throw conflict()
}

export async function createCheck(
  input: CheckOwner & { sessionId: string; agentCaller: boolean; request: CheckRequest },
  now = new Date(),
): Promise<ScheduledCheck> {
  const owner = { userId: input.userId, teamId: input.teamId }
  const plan = planCheck(input.request, now)
  const gate = parseCheck(input.request.check, owner, input.agentCaller)

  await assertCanCreateTrigger(owner)
  if (!(await ownConversation(owner.userId, input.sessionId, owner.teamId)))
    throw new AppError(404, 'not_found', 'Conversation not found')
  await tidy(owner, now)
  await assertRoom(owner, input.sessionId)
  let baseline: ScheduledCheck['baseline']

  if (gate.kind === 'reads') {
    await assertReadsDestinationPrivate(owner.userId, owner.teamId, input.sessionId)
    baseline = (await evaluateSteps(gate, undefined, owner, liveReadsPort, now)).next
  }
  const row: ScheduledCheck = {
    _id: new ObjectId(),
    ...owner,
    sessionId: input.sessionId,
    createdBy: input.agentCaller ? 'bot' : 'owner',
    label: plan.label,
    gate,
    ...(baseline ? { baseline } : {}),
    dueAt: plan.dueAt,
    status: 'proposed',
    expireAt: new Date(plan.dueAt.getTime() + KEPT_AFTER_DUE_MS),
    createdAt: now,
    updatedAt: now,
  }

  await scheduledChecks().insertOne(row)
  if (input.agentCaller) return row
  try {
    return await arm(row, now)
  } catch (error) {
    await scheduledChecks().deleteOne({ _id: row._id, status: 'proposed' })
    throw error
  }
}

async function getCheck(owner: CheckOwner, id: string): Promise<ScheduledCheck> {
  const found = ObjectId.isValid(id)
    ? await scheduledChecks().findOne({ _id: new ObjectId(id), ...owner })
    : null

  if (!found) throw new AppError(404, 'not_found', 'Check not found')

  return found
}

/** The owner accepts a Bot's proposal exactly as it was shown: a proposal cannot be edited. */
export async function approveCheck(
  owner: CheckOwner,
  id: string,
  now = new Date(),
): Promise<ScheduledCheck> {
  const row = await getCheck(owner, id)

  if (row.status !== 'proposed') throw conflict()
  await assertCanCreateTrigger(owner)

  return arm(row, now)
}

/** Cancelling and starting compete for the same state, so a cancelled check never runs. */
export async function cancelCheck(
  owner: CheckOwner,
  id: string,
  now = new Date(),
): Promise<ScheduledCheck> {
  const row = await getCheck(owner, id)

  if (row.status === 'cancelled') return row
  const cancelled = await scheduledChecks().findOneAndUpdate(
    { _id: row._id, status: { $in: ['proposed', 'scheduled'] } },
    { $set: { status: 'cancelled', updatedAt: now } },
    { returnDocument: 'after' },
  )

  if (!cancelled) throw conflict()
  if (cancelled.reminderId) await dropReminder(cancelled.reminderId)

  return cancelled
}

export async function listChecks(owner: CheckOwner, now = new Date()): Promise<ScheduledCheck[]> {
  await tidy(owner, now)

  return scheduledChecks().find(owner).sort({ createdAt: -1 }).limit(200).toArray()
}
