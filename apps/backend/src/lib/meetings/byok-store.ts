// Workspace BYOK Recall.ai account storage (MEP-831): sealed API key + strict region whitelist.
import { randomUUID } from 'node:crypto'

import { RECALL_REGIONS } from '@/config/meetings'
import { decryptRecallApiKey, encryptRecallApiKey } from '@/lib/byos/secrets'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { sameTeam } from '@/mexerica/team-data/sign-in-erasure'

import { registerOwnMeetingCredentialsResolver } from './bot-store'

import type { RecallCredentials } from './bot-store'
import type { RecallRegion, RecallSttProvider } from '@/config/meetings'
import type { EncryptedSecret } from '@/lib/byos/secrets'

export type MeetingRecallByokRecord = {
  /** Stable binding id referenced by `mexerica_meeting_bots.bindingId` and webhook URLs. */
  _id: string
  teamId: string
  encryptedApiKey: EncryptedSecret
  last4: string
  region: RecallRegion
  sttProvider?: RecallSttProvider
  transcriptProvider?: Record<string, unknown>
  keyRejectedAt?: Date
  keyRejectedReason?: string
  createdBy: string
  createdAt: Date
  updatedAt: Date
}

export type PublicRecallByokView =
  | { configured: false }
  | {
      configured: true
      bindingId: string
      region: RecallRegion
      last4: string | null
      sttProvider?: RecallSttProvider
      hasCustomTranscriptProvider: boolean
      keyRejectedAt?: string
      keyRejectedReason?: string
      updatedAt: string
    }

export const meetingRecallByokAccounts = () =>
  db().collection<MeetingRecallByokRecord>('mexerica_meeting_byok_accounts')

let indexes: Promise<unknown> | undefined

export function ensureMeetingByokIndexes(): Promise<unknown> {
  const col = meetingRecallByokAccounts()

  if (typeof col.createIndex !== 'function') return Promise.resolve()
  indexes ??= col.createIndex({ teamId: 1 }, { unique: true }).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

/** Validates a Recall.ai region against the strict 4-region allowlist to prevent SSRF. */
export function assertRecallRegion(region: string): RecallRegion {
  if ((RECALL_REGIONS as readonly string[]).includes(region)) return region as RecallRegion
  throw new AppError(
    400,
    'invalid_recall_region',
    `Recall.ai region must be one of: ${RECALL_REGIONS.join(', ')}`,
  )
}

export function keyLast4(apiKey: string): string {
  const trimmed = apiKey.trim()

  return trimmed.slice(-4)
}

export function publicRecallByokView(
  record: MeetingRecallByokRecord | null,
  includeLast4: boolean,
): PublicRecallByokView {
  if (!record) return { configured: false }

  return {
    configured: true,
    bindingId: record._id,
    region: record.region,
    last4: includeLast4 ? record.last4 : null,
    ...(record.sttProvider ? { sttProvider: record.sttProvider } : {}),
    hasCustomTranscriptProvider: Boolean(record.transcriptProvider),
    ...(record.keyRejectedAt ? { keyRejectedAt: record.keyRejectedAt.toISOString() } : {}),
    ...(record.keyRejectedReason ? { keyRejectedReason: record.keyRejectedReason } : {}),
    updatedAt: record.updatedAt.toISOString(),
  }
}

export async function findTeamRecallByok(teamId: string): Promise<MeetingRecallByokRecord | null> {
  try {
    return await meetingRecallByokAccounts().findOne({ teamId })
  } catch {
    return null
  }
}

export async function hasTeamRecallByok(teamId: string): Promise<boolean> {
  return Boolean(await findTeamRecallByok(teamId))
}

export async function findRecallByokByBindingId(
  bindingId: string,
): Promise<MeetingRecallByokRecord | null> {
  try {
    return await meetingRecallByokAccounts().findOne({ _id: bindingId })
  } catch {
    return null
  }
}

export async function upsertTeamRecallByok(input: {
  teamId: string
  userId: string
  apiKey: string
  region: string
  sttProvider?: RecallSttProvider
  transcriptProvider?: Record<string, unknown> | null
}): Promise<MeetingRecallByokRecord> {
  await ensureMeetingByokIndexes()
  const region = assertRecallRegion(input.region)
  const trimmedKey = input.apiKey.trim()

  if (!trimmedKey) throw new AppError(400, 'invalid_recall_key', 'Recall.ai API key is required')
  const now = new Date()
  const existing = await findTeamRecallByok(input.teamId)
  const record: MeetingRecallByokRecord = {
    _id: existing?._id ?? randomUUID(),
    teamId: input.teamId,
    encryptedApiKey: encryptRecallApiKey(trimmedKey),
    last4: keyLast4(trimmedKey),
    region,
    ...(input.sttProvider ? { sttProvider: input.sttProvider } : {}),
    ...(input.transcriptProvider ? { transcriptProvider: input.transcriptProvider } : {}),
    createdBy: existing?.createdBy ?? input.userId,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  }

  if (existing) {
    const unset: Record<string, ''> = { keyRejectedAt: '', keyRejectedReason: '' }

    if (!input.sttProvider) unset.sttProvider = ''
    if (!input.transcriptProvider) unset.transcriptProvider = ''
    await meetingRecallByokAccounts().updateOne(
      { _id: existing._id },
      {
        $set: {
          encryptedApiKey: record.encryptedApiKey,
          last4: record.last4,
          region: record.region,
          ...(record.sttProvider ? { sttProvider: record.sttProvider } : {}),
          ...(record.transcriptProvider ? { transcriptProvider: record.transcriptProvider } : {}),
          updatedAt: now,
        },
        $unset: unset,
      },
    )
  } else {
    await meetingRecallByokAccounts().insertOne(record)
  }

  return record
}

export async function markTeamRecallByokRejected(
  bindingId: string,
  reason: string,
  at = new Date(),
): Promise<void> {
  await meetingRecallByokAccounts().updateOne(
    { _id: bindingId },
    { $set: { keyRejectedAt: at, keyRejectedReason: reason, updatedAt: at } },
  )
}

export async function clearTeamRecallByokRejected(bindingId: string): Promise<void> {
  await meetingRecallByokAccounts().updateOne(
    { _id: bindingId },
    { $unset: { keyRejectedAt: '', keyRejectedReason: '' }, $set: { updatedAt: new Date() } },
  )
}

export async function deleteTeamRecallByok(teamId: string): Promise<boolean> {
  const result = await meetingRecallByokAccounts().deleteOne({ teamId })

  return result.deletedCount > 0
}

export function decryptTeamRecallCredentials(record: MeetingRecallByokRecord): RecallCredentials {
  return {
    apiKey: decryptRecallApiKey(record.encryptedApiKey),
    region: assertRecallRegion(record.region),
  }
}

export async function resolveOwnMeetingCredentials(record: {
  teamId: string
  bindingId: string | null
  region: RecallRegion
}): Promise<RecallCredentials | undefined> {
  const binding = record.bindingId
    ? await findRecallByokByBindingId(record.bindingId)
    : await findTeamRecallByok(record.teamId)

  if (!binding || binding.teamId !== record.teamId) return undefined

  return decryptTeamRecallCredentials(binding)
}

// Register the BYOK credentials resolver whenever this module is loaded.
registerOwnMeetingCredentialsResolver(resolveOwnMeetingCredentials)

export const eraseTeamRecallByok = (teamId: string) =>
  meetingRecallByokAccounts().deleteMany({ teamId: sameTeam(teamId) })
