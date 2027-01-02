import { z } from 'zod'

import { db } from '@/lib/db'

/** `automatic` is the team that never saved a limit: a model's price step may then lower it. */
export const DEFAULT_AUTO_COMPACTION = {
  enabled: true,
  compactAtTokens: 300_000,
  automatic: true,
}
export const AUTO_COMPACTION_COLLECTION = 'mexerica_auto_compaction_settings'

export const autoCompactionPatch = z
  .object({
    enabled: z.boolean().optional(),
    // `null` forgets the saved limit, which is not the same as saving 300K.
    compactAtTokens: z
      .number()
      .int()
      .min(80_000)
      .max(1_000_000)
      .multipleOf(20_000)
      .nullable()
      .optional(),
  })
  .strict()
  .refine(({ enabled, compactAtTokens }) => enabled !== undefined || compactAtTokens !== undefined)

export type AutoCompaction = typeof DEFAULT_AUTO_COMPACTION
export type AutoCompactionPatch = z.infer<typeof autoCompactionPatch>

type StoredSettings = { _id: string; enabled?: boolean; compactAtTokens?: number }

const settings = () => db().collection<StoredSettings>(AUTO_COMPACTION_COLLECTION)

export async function readAutoCompaction(teamId: string): Promise<AutoCompaction> {
  const doc = await settings().findOne({ _id: teamId })

  return {
    enabled: doc?.enabled ?? DEFAULT_AUTO_COMPACTION.enabled,
    compactAtTokens: doc?.compactAtTokens ?? DEFAULT_AUTO_COMPACTION.compactAtTokens,
    automatic: doc?.compactAtTokens === undefined,
  }
}

export async function saveAutoCompaction(teamId: string, patch: AutoCompactionPatch) {
  const { compactAtTokens, ...rest } = patch
  const forget = compactAtTokens === null
  const set = typeof compactAtTokens === 'number' ? { ...rest, compactAtTokens } : rest

  await settings().updateOne(
    { _id: teamId },
    {
      ...(Object.keys(set).length > 0 && { $set: set }),
      ...(forget && { $unset: { compactAtTokens: '' } }),
    },
    { upsert: true },
  )

  return readAutoCompaction(teamId)
}

export const eraseAutoCompaction = (teamId: string) => settings().deleteOne({ _id: teamId })
