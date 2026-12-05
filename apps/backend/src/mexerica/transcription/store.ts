import { db } from '@/lib/db'

import type { TranscriptionQuota, TranscriptionUsage } from './types'

export const transcriptionUsage = () =>
  db().collection<TranscriptionUsage>('mexerica_transcription_usage')
export const transcriptionQuotas = () =>
  db().collection<TranscriptionQuota>('mexerica_transcription_quotas')

/** The month a use counts against, in UTC. */
export function usageMonth(at: Date): string {
  return at.toISOString().slice(0, 7)
}

export function usageId(userId: string, at: Date): string {
  return `${userId}:${usageMonth(at)}`
}

let indexes: Promise<unknown> | undefined

/** Built on first use, so nothing changes at boot while the feature is off. */
export function ensureTranscriptionIndexes(): Promise<unknown> {
  indexes ??= Promise.all([
    transcriptionUsage().createIndex({ userId: 1, month: 1 }),
    transcriptionUsage().createIndex({ month: 1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}
