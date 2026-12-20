import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { db } from '@/lib/db'
import { sameTeam } from '@/mexerica/team-data/sign-in-erasure'

import type { RecallRegion } from '@/config/meetings'
import type { KeySource } from '@/mexerica/metering/events'

export type MeetingBotStatus = 'creating' | 'active' | 'ended' | 'failed'
export type MeetingSettlementStatus = 'pending' | 'settled' | 'not_applicable'

export type RecallCredentials = {
  apiKey: string
  region: RecallRegion
}

export type RecallStatusChange = {
  code: string
  sub_code?: string | null
  created_at?: string
}

export type MeetingBotRecord = {
  /** Local id created before POST /bot/, so a crash mid-join still leaves a trace. */
  _id: string
  botId?: string
  teamId: string
  userId: string
  parentBotSessionId: string
  sessionId?: string
  botName: string
  meetingUrl: string
  platform: string
  accountKind: KeySource
  bindingId: string | null
  region: RecallRegion
  status: MeetingBotStatus
  lastStatusCode?: string | null
  lastStatusSubCode?: string | null
  joined: boolean
  createdAt: Date
  joiningAt?: Date
  joinedAt?: Date
  endedAt?: Date
  capSeconds: number
  billableSeconds?: number
  joinTimeoutLoggedAt?: Date
  meteredAt?: Date
  settlementStatus: MeetingSettlementStatus
  settlementAttempts: number
  settledAt?: Date
  /** Drive document id created in `/transcriptions` when the meeting ended. */
  driveDocumentId?: string
  /** SHA-256 hex hash of the per-bot webhook token used by BYOK (`accountKind === 'own'`) bots. */
  webhookTokenHash?: string
  /** Total Google TTS characters and spoken replies sent via Recall `output_audio` (MEP-832/834). */
  ttsChars?: number
  ttsCalls?: number
}

/** Matches mexerica_usage_events retention (13 months). */
export const MEETING_BOT_RETENTION_DAYS = 395

export const meetingBots = () => db().collection<MeetingBotRecord>('mexerica_meeting_bots')

let indexes: Promise<unknown> | undefined

export function ensureMeetingBotIndexes(): Promise<unknown> {
  const col = meetingBots()

  if (typeof col.createIndex !== 'function') return Promise.resolve()
  indexes ??= Promise.all([
    col.createIndex({ botId: 1 }, { unique: true, sparse: true }),
    col.createIndex({ teamId: 1, createdAt: -1 }),
    col.createIndex({ teamId: 1, userId: 1, createdAt: -1, _id: -1 }),
    col.createIndex({ status: 1, createdAt: 1 }),
    col.createIndex({ createdAt: 1 }, { expireAfterSeconds: MEETING_BOT_RETENTION_DAYS * 86_400 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export type OwnCredentialsResolver = (
  record: Pick<MeetingBotRecord, 'teamId' | 'bindingId' | 'region'>,
) => Promise<RecallCredentials | undefined>

let ownCredentialsResolver: OwnCredentialsResolver | undefined

/** Hook for workspace BYOK (MEP-831) to supply credentials for `accountKind === 'own'` bots. */
export function registerOwnMeetingCredentialsResolver(
  resolver: OwnCredentialsResolver | undefined,
): void {
  ownCredentialsResolver = resolver
}

export async function createPendingMeetingBot(input: {
  teamId: string
  userId: string
  parentBotSessionId: string
  botName: string
  meetingUrl: string
  platform: string
  accountKind: KeySource
  bindingId: string | null
  region: RecallRegion
  capSeconds: number
  createdAt?: Date
  webhookTokenHash?: string
}): Promise<MeetingBotRecord> {
  await ensureMeetingBotIndexes()
  const record: MeetingBotRecord = {
    _id: randomUUID(),
    teamId: input.teamId,
    userId: input.userId,
    parentBotSessionId: input.parentBotSessionId,
    botName: input.botName,
    meetingUrl: input.meetingUrl,
    platform: input.platform,
    accountKind: input.accountKind,
    bindingId: input.bindingId,
    region: input.region,
    status: 'creating',
    joined: false,
    createdAt: input.createdAt ?? new Date(),
    capSeconds: input.capSeconds,
    settlementStatus: 'not_applicable',
    settlementAttempts: 0,
    ...(input.webhookTokenHash ? { webhookTokenHash: input.webhookTokenHash } : {}),
  }

  await meetingBots().insertOne(record)

  return record
}

export async function attachCreatedMeetingBot(recordId: string, botId: string): Promise<void> {
  await meetingBots().updateOne({ _id: recordId }, { $set: { botId, status: 'active' } })
}

export async function markMeetingBotCreateFailed(
  recordId: string,
  now = new Date(),
): Promise<void> {
  await meetingBots().updateOne(
    { _id: recordId },
    {
      $set: {
        status: 'failed',
        endedAt: now,
        billableSeconds: 0,
        settlementStatus: 'not_applicable',
      },
    },
  )
}

export async function attachMeetingTaskSession(recordId: string, sessionId: string): Promise<void> {
  await meetingBots().updateOne({ _id: recordId }, { $set: { sessionId } })
}

export async function findMeetingBotByBotId(botId: string): Promise<MeetingBotRecord | null> {
  try {
    return await meetingBots().findOne({ botId })
  } catch {
    return null
  }
}

export async function listPendingTeamMeetingBots(teamId: string): Promise<MeetingBotRecord[]> {
  try {
    return await meetingBots()
      .find({
        teamId,
        status: { $in: ['creating', 'active'] },
        sessionId: { $exists: false },
      })
      .toArray()
  } catch {
    return []
  }
}

const BILLING_START_CODES = new Set([
  'joining_call',
  'in_waiting_room',
  'in_call_not_recording',
  'in_call_recording',
])

const TERMINAL_STATUS_CODES = new Set(['call_ended', 'done', 'fatal'])

function parseIso(value?: string): Date | undefined {
  if (!value) return undefined
  const parsed = Date.parse(value)

  return Number.isFinite(parsed) ? new Date(parsed) : undefined
}

export function extractRecallTimeline(changes: readonly RecallStatusChange[]): {
  joiningAt?: Date
  joinedAt?: Date
  endedAt?: Date
  joined: boolean
  last?: RecallStatusChange
} {
  let joiningAt: Date | undefined
  let joinedAt: Date | undefined
  let endedAt: Date | undefined
  let joined = false

  for (const change of changes) {
    const at = parseIso(change.created_at)

    if (!joiningAt && BILLING_START_CODES.has(change.code) && at) joiningAt = at
    if (change.code.startsWith('in_call')) {
      joined = true
      if (!joinedAt && at) joinedAt = at
    }
    if (!endedAt && TERMINAL_STATUS_CODES.has(change.code) && at) endedAt = at
  }

  return { joiningAt, joinedAt, endedAt, joined, last: changes.at(-1) }
}

/**
 * Billable duration in whole seconds (rounded up), starting at `joining_call` (which includes
 * waiting-room time) through the first terminal status.
 */
export function computeBillableSeconds(input: {
  createdAt: Date
  joiningAt?: Date
  endedAt: Date
}): number {
  const start = input.joiningAt ?? input.createdAt
  const diffMs = input.endedAt.getTime() - start.getTime()

  if (!Number.isFinite(diffMs) || diffMs <= 0) return 0

  return Math.ceil(diffMs / 1000)
}

/** Updates intermediate lifecycle milestones from Recall status webhooks without ending the bot. */
export async function recordMeetingBotStatusEvent(
  botId: string,
  eventName: string,
  code?: string,
  subCode?: string | null,
  at = new Date(),
): Promise<void> {
  const normalized = code ?? eventName.replace(/^bot\./, '')
  const set: Partial<MeetingBotRecord> = {
    lastStatusCode: normalized,
    lastStatusSubCode: subCode ?? null,
  }

  if (normalized.startsWith('in_call')) set.joined = true
  const existing = await findMeetingBotByBotId(botId)

  if (!existing) return
  if (!existing.joiningAt && BILLING_START_CODES.has(normalized)) set.joiningAt = at
  if (!existing.joinedAt && normalized.startsWith('in_call')) set.joinedAt = at
  await meetingBots().updateOne({ _id: existing._id }, { $set: set })
}

/**
 * Resolves Recall credentials for a specific bot record. Returns `undefined` when the bot uses the
 * server's default global configuration on the same region so callers fall back to `recallConfig()`.
 */
export async function resolveMeetingBotCredentials(
  botId: string,
): Promise<RecallCredentials | undefined> {
  const record = await findMeetingBotByBotId(botId)

  if (!record) return undefined
  if (record.accountKind === 'own') {
    if (!ownCredentialsResolver) return undefined

    return ownCredentialsResolver(record)
  }
  const globalRecall = config.meetings.recall

  if (!globalRecall || record.region === globalRecall.region) return undefined

  return { apiKey: globalRecall.apiKey, region: record.region }
}

export const eraseAccountMeetingBots = (userId: string) => meetingBots().deleteMany({ userId })

export const eraseTeamMeetingBots = (teamId: string) =>
  meetingBots().deleteMany({ teamId: sameTeam(teamId) })
