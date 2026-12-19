import { db } from '@/lib/db'

import { defaultPostToolConfig, postToolConfigSchema } from './policy'

import type { PostToolConfig } from './policy'

export type PostToolCheckScope = {
  teamId: string
  userId: string
  sessionId: string
}

export type PostToolCheckDoc = PostToolCheckScope & {
  config: PostToolConfig
  updatedAt: Date
}

export const postToolChecks = () => db().collection<PostToolCheckDoc>('mexerica_post_tool_checks')

let indexPromise: Promise<unknown> | undefined

export function ensurePostToolCheckIndexes(): Promise<unknown> {
  indexPromise ??= postToolChecks()
    .createIndex({ teamId: 1, userId: 1, sessionId: 1 }, { unique: true })
    .catch((error: unknown) => {
      indexPromise = undefined
      throw error
    })

  return indexPromise
}

function ownerFilter(scope: PostToolCheckScope) {
  return {
    teamId: scope.teamId,
    userId: scope.userId,
    sessionId: scope.sessionId,
  }
}

export async function readPostToolConfig(scope: PostToolCheckScope): Promise<PostToolConfig> {
  await ensurePostToolCheckIndexes()
  const doc = await postToolChecks().findOne(ownerFilter(scope))

  if (!doc) return defaultPostToolConfig()
  const parsed = postToolConfigSchema.safeParse(doc.config)

  return parsed.success ? parsed.data : defaultPostToolConfig()
}

export async function writePostToolConfig(
  scope: PostToolCheckScope,
  config: PostToolConfig,
  now = new Date(),
): Promise<PostToolCheckDoc> {
  await ensurePostToolCheckIndexes()
  const normalized = postToolConfigSchema.parse(config)
  const filter = ownerFilter(scope)
  const saved = await postToolChecks().findOneAndUpdate(
    filter,
    {
      $set: { config: normalized, updatedAt: now },
      $setOnInsert: filter,
    },
    { upsert: true, returnDocument: 'after' },
  )

  return saved ?? { ...filter, config: normalized, updatedAt: now }
}

export async function deletePostToolConfig(scope: PostToolCheckScope): Promise<boolean> {
  await ensurePostToolCheckIndexes()
  const result = await postToolChecks().deleteOne(ownerFilter(scope))

  return result.deletedCount > 0
}
