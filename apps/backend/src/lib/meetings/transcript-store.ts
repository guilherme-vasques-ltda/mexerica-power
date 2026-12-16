import { config } from '@/config'
import { db } from '@/lib/db'
import { logError } from '@/lib/observability'
import { storageContext } from '@/mexerica/bot-storage/context'
import { actorFor } from '@/mexerica/drive/access'
import { createFor } from '@/mexerica/drive/service'
import { sameTeam } from '@/mexerica/team-data/sign-in-erasure'
import {
  formatMeetingDriveMarkdown,
  isBotTranscriptSpeaker,
} from '@/mexerica/transcript-human-guard'
import { accountDeletionRequested } from '@/mexerica/voice/key-store'

import { meetingBots } from './bot-store'

import type { MeetingBotRecord } from './bot-store'

export type MeetingTranscriptSegment = {
  /** Recall webhook delivery id so redeliveries are stored once. */
  _id: string
  botId: string
  sessionId: string
  teamId: string
  userId: string
  kind: 'speech' | 'chat'
  speaker: string
  participantId: number | null
  isBotSpeaker: boolean
  text: string
  /** Millisecond timestamp from Recall (ordered chronologically, fallback server receive time). */
  recallTimestampMs: number
  createdAt: Date
}

export const MEETING_TRANSCRIPTS_FOLDER = '/transcriptions'
export const MEETING_TRANSCRIPT_RETENTION_DAYS = 90

export const meetingTranscripts = () =>
  db().collection<MeetingTranscriptSegment>('mexerica_meeting_transcripts')

let indexes: Promise<unknown> | undefined

export function ensureMeetingTranscriptIndexes(): Promise<unknown> {
  const col = meetingTranscripts()

  if (typeof col.createIndex !== 'function') return Promise.resolve()
  indexes ??= Promise.all([
    col.createIndex({ botId: 1, recallTimestampMs: 1, createdAt: 1 }),
    col.createIndex({ sessionId: 1, recallTimestampMs: 1 }),
    col.createIndex({ teamId: 1, createdAt: -1 }),
    col.createIndex(
      { createdAt: 1 },
      { expireAfterSeconds: MEETING_TRANSCRIPT_RETENTION_DAYS * 86_400 },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

/** Extracts Recall's best available millisecond timestamp from a transcript/chat payload. */
export function extractRecallTimestampMs(
  words?: readonly {
    start_timestamp?: { absolute?: string | null; relative?: number | null }
  }[],
  fallbackMs = Date.now(),
  baseMs?: number,
): number {
  const first = words?.[0]?.start_timestamp

  if (first?.absolute) {
    const parsed = Date.parse(first.absolute)

    if (Number.isFinite(parsed)) return parsed
  }
  if (typeof first?.relative === 'number' && Number.isFinite(first.relative)) {
    return Math.round((baseMs ?? fallbackMs) + first.relative * 1000)
  }

  return fallbackMs
}

export async function appendMeetingSegment(input: {
  deliveryId: string
  botId: string
  sessionId: string
  teamId: string
  userId: string
  botName: string
  kind: 'speech' | 'chat'
  speaker: string
  participantId?: number | null
  text: string
  recallTimestampMs: number
  createdAt?: Date
}): Promise<boolean> {
  await ensureMeetingTranscriptIndexes()
  const existing = await meetingTranscripts().findOne(
    { _id: input.deliveryId },
    { projection: { _id: 1 } },
  )

  if (existing) return false
  const segment: MeetingTranscriptSegment = {
    _id: input.deliveryId,
    botId: input.botId,
    sessionId: input.sessionId,
    teamId: input.teamId,
    userId: input.userId,
    kind: input.kind,
    speaker: input.speaker || 'Participant',
    participantId: input.participantId ?? null,
    isBotSpeaker: isBotTranscriptSpeaker(input.speaker, input.botName),
    text: input.text,
    recallTimestampMs: input.recallTimestampMs,
    createdAt: input.createdAt ?? new Date(),
  }

  try {
    await meetingTranscripts().insertOne(segment)

    return true
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 11000) return false
    throw error
  }
}

export async function listMeetingSegments(botId: string): Promise<MeetingTranscriptSegment[]> {
  const rows = await meetingTranscripts().find({ botId }).toArray()

  return rows.sort((a, b) => {
    const diff = a.recallTimestampMs - b.recallTimestampMs

    return diff !== 0 ? diff : a.createdAt.getTime() - b.createdAt.getTime()
  })
}

export type SaveDriveDocument = (input: {
  teamId: string
  userId: string
  title: string
  content: string
  folder: string
}) => Promise<{ id: string; title: string; folder: string }>

async function defaultSaveDriveDocument(input: {
  teamId: string
  userId: string
  title: string
  content: string
  folder: string
}): Promise<{ id: string; title: string; folder: string }> {
  const actor = await actorFor(input.teamId, input.userId)
  const doc = await createFor(storageContext(), actor, {
    scope: 'personal',
    title: input.title,
    content: input.content,
    folder: input.folder,
    template: false,
  })

  return { id: doc.id, title: doc.title, folder: doc.folder }
}

/**
 * Saves the meeting transcript + pending commitments (MEP-443) to the inviter's personal
 * Mexerica Drive under `/transcriptions`. Idempotent per bot via `driveDocumentId`.
 */
export async function saveMeetingTranscriptToDrive(
  record: Pick<
    MeetingBotRecord,
    | '_id'
    | 'botId'
    | 'teamId'
    | 'userId'
    | 'botName'
    | 'platform'
    | 'createdAt'
    | 'endedAt'
    | 'driveDocumentId'
  >,
  title: string,
  segments: readonly MeetingTranscriptSegment[],
  deps: {
    driveEnabled?: () => boolean
    deletionRequested?: (userId: string) => Promise<boolean>
    saveDocument?: SaveDriveDocument
  } = {},
): Promise<{ id: string; title: string; folder: string } | null> {
  if (record.driveDocumentId) {
    return { id: record.driveDocumentId, title, folder: MEETING_TRANSCRIPTS_FOLDER }
  }
  const enabled = deps.driveEnabled
    ? deps.driveEnabled()
    : config.mexericaBotStorage.enabled && config.mexericaBotStorage.shared

  if (!enabled) return null
  const deletionRequested = deps.deletionRequested ?? accountDeletionRequested

  if (await deletionRequested(record.userId)) return null

  const endedAt = record.endedAt ?? new Date()
  const safeTitle = title.slice(0, 140) || `Meeting ${record.createdAt.toISOString().slice(0, 10)}`
  const markdown = formatMeetingDriveMarkdown({
    title: safeTitle,
    platform: record.platform,
    startedAt: record.createdAt,
    endedAt,
    botName: record.botName,
    segments,
  })

  try {
    const save = deps.saveDocument ?? defaultSaveDriveDocument
    const saved = await save({
      teamId: record.teamId,
      userId: record.userId,
      title: safeTitle,
      content: markdown,
      folder: MEETING_TRANSCRIPTS_FOLDER,
    })

    await meetingBots()
      .updateOne({ _id: record._id }, { $set: { driveDocumentId: saved.id } })
      .catch(() => undefined)

    return saved
  } catch (error) {
    logError('meeting.drive_save_failed', error, {
      bot_id: record.botId,
      team_id: record.teamId,
    })

    return null
  }
}

export const eraseAccountMeetingTranscripts = (userId: string) =>
  meetingTranscripts().deleteMany({ userId })

export const eraseTeamMeetingTranscripts = (teamId: string) =>
  meetingTranscripts().deleteMany({ teamId: sameTeam(teamId) })
