// One GitHub account-rules document per member and team (`mexerica_github_account_rules`).
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { GithubAccountRuleException, GithubAccountRules } from './resolve'

export type GithubAccountRulesRecord = GithubAccountRules & { revision: number }

type GithubAccountRulesDoc = GithubAccountRulesRecord & {
  _id: string
  teamId: string
  userId: string
  updatedAt: Date
}

const DEFAULT_RULES: GithubAccountRulesRecord = {
  enabled: true,
  defaultConnectionId: null,
  exceptions: [],
  revision: 0,
}

const rulesCollection = () =>
  db().collection<GithubAccountRulesDoc>('mexerica_github_account_rules')
const documentId = (teamId: string, userId: string) => `${teamId}:${userId}`

export async function getGithubAccountRules(
  teamId: string,
  userId: string,
): Promise<GithubAccountRulesRecord> {
  const doc = await rulesCollection().findOne({ _id: documentId(teamId, userId) })

  if (!doc) return { ...DEFAULT_RULES, exceptions: [] }

  return {
    enabled: doc.enabled,
    defaultConnectionId: doc.defaultConnectionId,
    exceptions: doc.exceptions,
    revision: doc.revision,
  }
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000
}

/** Saves only when the revision shown matches the stored one; otherwise the caller reads it again. */
export async function saveGithubAccountRules(
  teamId: string,
  userId: string,
  input: GithubAccountRulesRecord,
): Promise<GithubAccountRulesRecord> {
  const revision = input.revision + 1
  const exceptions: GithubAccountRuleException[] = input.exceptions.map((rule) => ({ ...rule }))

  try {
    const result = await rulesCollection().updateOne(
      { _id: documentId(teamId, userId), revision: input.revision },
      {
        $set: {
          teamId,
          userId,
          enabled: input.enabled,
          defaultConnectionId: input.defaultConnectionId,
          exceptions,
          revision,
          updatedAt: new Date(),
        },
      },
      { upsert: input.revision === 0 },
    )

    if (result.matchedCount === 0 && result.upsertedCount === 0) throw conflict()
  } catch (error) {
    if (isDuplicateKey(error)) throw conflict()
    throw error
  }

  return {
    enabled: input.enabled,
    defaultConnectionId: input.defaultConnectionId,
    exceptions,
    revision,
  }
}

function conflict() {
  return new AppError(
    409,
    'github_account_rules_conflict',
    'These GitHub account rules changed in the meantime; try again',
  )
}
