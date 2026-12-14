// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import {
  autopilotRuleId,
  CLOSED_RULE_TTL_MS,
  MAX_ENABLED_AUTOPILOT_RULES,
  MAX_RULE_EVIDENCE,
  MAX_SUGGESTED_AUTOPILOT_RULES,
  SUGGESTED_RULE_TTL_MS,
  validateRuleDraft,
} from './autopilot-rules-policy'
import { normalizeAutopilotScope } from './autopilot-settings-policy'

import type {
  AutopilotRuleDoc,
  AutopilotRuleEvidenceDoc,
  AutopilotRuleKind,
  PromptAutopilotRule,
} from './autopilot-rules-policy'
import type { Scope } from './proposal-store'

const MAX_LIST_LIMIT = MAX_ENABLED_AUTOPILOT_RULES + MAX_SUGGESTED_AUTOPILOT_RULES

export const autopilotRulesCollection = () =>
  db().collection<AutopilotRuleDoc>('mexerica_berga_autopilot_rules')

export async function setupAutopilotRules(): Promise<void> {
  const col = autopilotRulesCollection()

  await Promise.all([
    col.createIndex({ teamId: 1, userId: 1, status: 1, updatedAt: -1 }),
    col.createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
  ])
}

export async function listAutopilotRuleDocs(scope: Scope): Promise<AutopilotRuleDoc[]> {
  const normalized = normalizeAutopilotScope(scope)
  const rows = await autopilotRulesCollection()
    .find(
      {
        teamId: normalized.teamId,
        userId: normalized.userId,
        status: { $in: ['suggested', 'enabled'] },
      },
      { maxTimeMS: 500 },
    )
    .sort({ updatedAt: -1, _id: 1 })
    .limit(MAX_LIST_LIMIT)
    .toArray()

  return rows.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'suggested' ? -1 : 1

    return b.updatedAt.getTime() - a.updatedAt.getTime()
  })
}

export async function findAutopilotRuleDoc(
  scope: Scope,
  id: string,
): Promise<AutopilotRuleDoc | null> {
  const normalized = normalizeAutopilotScope(scope)

  return autopilotRulesCollection().findOne(
    { _id: id, teamId: normalized.teamId, userId: normalized.userId },
    { maxTimeMS: 500 },
  )
}

export async function listEnabledAutopilotRules(scope: Scope): Promise<PromptAutopilotRule[]> {
  const normalized = normalizeAutopilotScope(scope)
  const docs = await autopilotRulesCollection()
    .find(
      { teamId: normalized.teamId, userId: normalized.userId, status: 'enabled' },
      { projection: { kind: 1, title: 1, instruction: 1 }, maxTimeMS: 500 },
    )
    .sort({ enabledAt: 1, _id: 1 })
    .limit(MAX_ENABLED_AUTOPILOT_RULES)
    .toArray()

  return docs
    .map((doc) => validateRuleDraft(doc))
    .filter((entry): entry is PromptAutopilotRule => entry !== null)
}

export type UpsertSuggestedInput = {
  kind: AutopilotRuleKind
  title: string
  instruction: string
  evidence: AutopilotRuleEvidenceDoc[]
}

/** Inserts a suggested rule unless it already exists (never resurrects dismissed/revoked or mutates enabled rules). */
export async function upsertSuggestedAutopilotRule(
  scope: Scope,
  input: UpsertSuggestedInput,
  now = new Date(),
): Promise<'created' | 'refreshed' | 'unchanged'> {
  const validated = validateRuleDraft(input)

  if (!validated || !input.evidence.length || input.evidence.length > MAX_RULE_EVIDENCE) {
    return 'unchanged'
  }
  const normalized = normalizeAutopilotScope(scope)
  const id = autopilotRuleId(normalized, validated.kind, validated.title, validated.instruction)
  const col = autopilotRulesCollection()
  const existing = await col.findOne(
    { _id: id, teamId: normalized.teamId, userId: normalized.userId },
    { maxTimeMS: 500 },
  )
  const purgeAt = new Date(now.getTime() + SUGGESTED_RULE_TTL_MS)

  if (existing) {
    if (existing.status !== 'suggested') return 'unchanged'
    await col.updateOne(
      { _id: id, teamId: normalized.teamId, userId: normalized.userId, status: 'suggested' },
      { $set: { evidence: input.evidence, updatedAt: now, purgeAt } },
      { maxTimeMS: 500 },
    )

    return 'refreshed'
  }
  const openSuggestions = await col.countDocuments(
    { teamId: normalized.teamId, userId: normalized.userId, status: 'suggested' },
    { maxTimeMS: 500 },
  )

  if (openSuggestions >= MAX_SUGGESTED_AUTOPILOT_RULES) return 'unchanged'
  try {
    await col.insertOne({
      _id: id,
      teamId: normalized.teamId,
      userId: normalized.userId,
      kind: validated.kind,
      status: 'suggested',
      title: validated.title,
      instruction: validated.instruction,
      evidence: input.evidence,
      revision: 1,
      createdAt: now,
      updatedAt: now,
      purgeAt,
    })

    return 'created'
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return 'unchanged'
    throw error
  }
}

const notFoundError = () => new AppError(404, 'not_found', 'Operational rule not found.')
const conflictError = () =>
  new AppError(409, 'conflict', 'The operational rule changed. Reload and retry.')
const limitError = () =>
  new AppError(
    409,
    'berga_autopilot_rules_limit',
    `You can keep at most ${String(MAX_ENABLED_AUTOPILOT_RULES)} active operational rules.`,
  )

export async function enableAutopilotRuleDoc(
  scope: Scope,
  id: string,
  revision: number,
  now = new Date(),
): Promise<AutopilotRuleDoc> {
  const normalized = normalizeAutopilotScope(scope)
  const col = autopilotRulesCollection()
  const enabledCount = await col.countDocuments(
    { teamId: normalized.teamId, userId: normalized.userId, status: 'enabled' },
    { maxTimeMS: 500 },
  )

  if (enabledCount >= MAX_ENABLED_AUTOPILOT_RULES) throw limitError()
  const updated = await col.findOneAndUpdate(
    {
      _id: id,
      teamId: normalized.teamId,
      userId: normalized.userId,
      status: 'suggested',
      revision,
    },
    {
      $set: { status: 'enabled', enabledAt: now, updatedAt: now },
      $unset: { purgeAt: '', revokedAt: '' },
      $inc: { revision: 1 },
    },
    { returnDocument: 'after', maxTimeMS: 500 },
  )

  if (!updated) {
    if (!(await findAutopilotRuleDoc(normalized, id))) throw notFoundError()
    throw conflictError()
  }
  const winners = await col
    .find(
      { teamId: normalized.teamId, userId: normalized.userId, status: 'enabled' },
      { projection: { _id: 1 }, maxTimeMS: 500 },
    )
    .sort({ enabledAt: 1, _id: 1 })
    .limit(MAX_ENABLED_AUTOPILOT_RULES)
    .toArray()

  if (!winners.some((row) => row._id === id)) {
    await col.updateOne(
      {
        _id: id,
        teamId: normalized.teamId,
        userId: normalized.userId,
        status: 'enabled',
        revision: updated.revision,
      },
      {
        $set: {
          status: 'suggested',
          updatedAt: now,
          purgeAt: new Date(now.getTime() + SUGGESTED_RULE_TTL_MS),
        },
        $unset: { enabledAt: '' },
        $inc: { revision: 1 },
      },
      { maxTimeMS: 500 },
    )
    throw limitError()
  }

  return updated
}

export async function dismissAutopilotRuleDoc(
  scope: Scope,
  id: string,
  revision: number,
  now = new Date(),
): Promise<AutopilotRuleDoc> {
  const normalized = normalizeAutopilotScope(scope)
  const updated = await autopilotRulesCollection().findOneAndUpdate(
    {
      _id: id,
      teamId: normalized.teamId,
      userId: normalized.userId,
      status: 'suggested',
      revision,
    },
    {
      $set: {
        status: 'dismissed',
        updatedAt: now,
        purgeAt: new Date(now.getTime() + CLOSED_RULE_TTL_MS),
      },
      $inc: { revision: 1 },
    },
    { returnDocument: 'after', maxTimeMS: 500 },
  )

  if (!updated) {
    if (!(await findAutopilotRuleDoc(normalized, id))) throw notFoundError()
    throw conflictError()
  }

  return updated
}

/** Atomic restrictive kill-switch: revokes an active rule even when the caller holds a stale revision. */
export async function revokeAutopilotRuleDoc(
  scope: Scope,
  id: string,
  now = new Date(),
): Promise<AutopilotRuleDoc> {
  const normalized = normalizeAutopilotScope(scope)
  const updated = await autopilotRulesCollection().findOneAndUpdate(
    { _id: id, teamId: normalized.teamId, userId: normalized.userId, status: 'enabled' },
    {
      $set: {
        status: 'revoked',
        revokedAt: now,
        updatedAt: now,
        purgeAt: new Date(now.getTime() + CLOSED_RULE_TTL_MS),
      },
      $unset: { enabledAt: '' },
      $inc: { revision: 1 },
    },
    { returnDocument: 'after', maxTimeMS: 500 },
  )

  if (updated) return updated
  const existing = await findAutopilotRuleDoc(normalized, id)

  if (!existing) throw notFoundError()
  if (existing.status === 'revoked') return existing
  throw conflictError()
}
