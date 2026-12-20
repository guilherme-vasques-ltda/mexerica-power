import { z } from 'zod'

import { db } from '@/lib/db'

export const DEFAULT_AUTO_COMPACTION = { enabled: true, compactAtTokens: 300_000 }
export const AUTO_COMPACTION_COLLECTION = 'mexerica_auto_compaction_settings'

export const autoCompactionPatch = z
  .object({
    enabled: z.boolean().optional(),
    compactAtTokens: z.number().int().min(80_000).max(1_000_000).multipleOf(20_000).optional(),
  })
  .strict()
  .refine(({ enabled, compactAtTokens }) => enabled !== undefined || compactAtTokens !== undefined)

export type AutoCompaction = typeof DEFAULT_AUTO_COMPACTION
export type AutoCompactionPatch = z.infer<typeof autoCompactionPatch>

const settings = () =>
  db().collection<AutoCompactionPatch & { _id: string }>(AUTO_COMPACTION_COLLECTION)

export async function readAutoCompaction(teamId: string): Promise<AutoCompaction> {
  const doc = await settings().findOne({ _id: teamId })

  return {
    enabled: doc?.enabled ?? DEFAULT_AUTO_COMPACTION.enabled,
    compactAtTokens: doc?.compactAtTokens ?? DEFAULT_AUTO_COMPACTION.compactAtTokens,
  }
}

export async function saveAutoCompaction(teamId: string, patch: AutoCompactionPatch) {
  await settings().updateOne({ _id: teamId }, { $set: patch }, { upsert: true })

  return readAutoCompaction(teamId)
}

export const eraseAutoCompaction = (teamId: string) => settings().deleteOne({ _id: teamId })
