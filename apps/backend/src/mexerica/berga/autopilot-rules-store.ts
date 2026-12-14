// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MongoServerError } from 'mongodb'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { verifiedQuotes } from '../memory-control/evidence'
import { allows, lockedPreferences } from '../memory-control/settings'

import {
  autopilotRuleEvidenceKey,
  autopilotRuleId,
  CLOSED_RULE_TTL_MS,
  MAX_ENABLED_AUTOPILOT_RULES,
  MAX_SUGGESTED_AUTOPILOT_RULES,
  ruleErrors,
  SUGGESTED_RULE_TTL_MS,
  toEvidencePointers,
  toRuleEvidenceDoc,
  validateRuleDraft,
} from './autopilot-rules-policy'
import { normalizeAutopilotScope } from './autopilot-settings-policy'

import type {
  AutopilotRuleDoc,
  AutopilotRuleEvidenceDoc,
  PromptAutopilotRule,
} from './autopilot-rules-policy'
import type { Scope } from './proposal-store'
import type { Preferences } from '../memory-control/settings'
import type { ClientSession } from 'mongodb'

const MAX_MS = { maxTimeMS: 500 }

export type UpsertSuggestedInput = PromptAutopilotRule & { evidence: AutopilotRuleEvidenceDoc[] }

export type EnableRuleVerifier = (
  prefs: Preferences,
  doc: AutopilotRuleDoc,
  session?: ClientSession,
) => Promise<boolean>

export const autopilotRulesCollection = () =>
  db().collection<AutopilotRuleDoc>('mexerica_berga_autopilot_rules')

export async function setupAutopilotRules(): Promise<void> {
  const col = autopilotRulesCollection()

  await Promise.all([
    col.createIndex({ teamId: 1, userId: 1, status: 1, updatedAt: -1 }),
    col.createIndex({ teamId: 1, userId: 1, kind: 1, evidenceKey: 1 }),
    col.createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
  ])
}

/** Queries suggested and enabled rules separately so active rules can never be truncated from the UI. */
export async function listAutopilotRuleDocs(scope: Scope): Promise<AutopilotRuleDoc[]> {
  const owner = normalizeAutopilotScope(scope)
  const col = autopilotRulesCollection()
  const [suggested, enabled] = await Promise.all([
    col
      .find({ ...owner, status: 'suggested' }, MAX_MS)
      .sort({ updatedAt: -1, _id: 1 })
      .limit(MAX_SUGGESTED_AUTOPILOT_RULES)
      .toArray(),
    col
      .find({ ...owner, status: 'enabled' }, MAX_MS)
      .sort({ enabledAt: -1, updatedAt: -1, _id: 1 })
      .toArray(),
  ])

  return [...suggested, ...enabled]
}

export const findAutopilotRuleDoc = (scope: Scope, id: string): Promise<AutopilotRuleDoc | null> =>
  autopilotRulesCollection().findOne({ _id: id, ...normalizeAutopilotScope(scope) }, MAX_MS)

export async function listEnabledAutopilotRules(scope: Scope): Promise<PromptAutopilotRule[]> {
  const owner = normalizeAutopilotScope(scope)
  const opts = { projection: { kind: 1, title: 1, instruction: 1 }, ...MAX_MS }
  const docs = await autopilotRulesCollection()
    .find({ ...owner, status: 'enabled' }, opts)
    .sort({ enabledAt: 1, _id: 1 })
    .limit(MAX_ENABLED_AUTOPILOT_RULES)
    .toArray()
  const active: PromptAutopilotRule[] = []

  for (const doc of docs) {
    const validated = validateRuleDraft(doc)

    if (validated) active.push(validated)
    else
      logError('mexerica.berga.autopilot_rule_invalid_skipped', new Error('Invalid stored rule'), {
        team_id: owner.teamId,
        rule_id: doc._id,
      })
  }

  return active
}

async function runRulesTx<T>(operation: (session: ClientSession) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      let result!: T

      await withTransaction(async (session) => {
        result = await operation(session)
      })

      return result
    } catch (error) {
      if (attempt >= 3 || !(error instanceof MongoServerError && error.code === 11000)) throw error
    }
  }
}

async function lockScopePreferences(
  owner: Scope,
  evidence: readonly AutopilotRuleEvidenceDoc[],
  session: ClientSession,
): Promise<Preferences> {
  const prefs = await lockedPreferences(owner, '', session)

  if (!prefs) throw ruleErrors.memoryPaused()
  if (!evidence.length || !evidence.every((entry) => allows(prefs, entry.sessionId)))
    throw ruleErrors.staleEvidence()

  return prefs
}

async function upsertSuggestedInTx(
  owner: Scope,
  validated: PromptAutopilotRule,
  input: AutopilotRuleEvidenceDoc[],
  now: Date,
  session: ClientSession,
): Promise<'created' | 'refreshed' | 'unchanged'> {
  const id = autopilotRuleId(owner, validated.kind, validated.title, validated.instruction)
  const col = autopilotRulesCollection()
  const purgeAt = new Date(now.getTime() + SUGGESTED_RULE_TTL_MS)

  const pointers = toEvidencePointers(input)

  if (!pointers) return 'unchanged'
  const prefs = await lockScopePreferences(owner, input, session)
  const live = await verifiedQuotes(owner, prefs, pointers, session)

  if (!live || live.some((q) => q.at.getTime() <= now.getTime() - CLOSED_RULE_TTL_MS))
    return 'unchanged'
  const evidence = live.map(toRuleEvidenceDoc)
  const evidenceKey = autopilotRuleEvidenceKey(evidence)
  const msgIds = evidence.map((entry) => entry.messageObjectId)
  const existing = await col.findOne({ _id: id, ...owner }, { session, ...MAX_MS })

  const closed = ['dismissed', 'revoked'] as const
  const prior = await col.findOne(
    {
      ...owner,
      _id: { $ne: id },
      $or: [
        { kind: validated.kind, evidenceKey },
        { status: { $in: [...closed] }, 'evidence.messageObjectId': { $in: msgIds } },
      ],
    },
    { session, projection: { _id: 1 }, ...MAX_MS },
  )

  if (prior) return 'unchanged'
  if (existing) {
    if (existing.status !== 'suggested') return 'unchanged'
    await col.updateOne(
      { _id: id, ...owner, status: 'suggested' },
      { $set: { evidence, evidenceKey, updatedAt: now, purgeAt }, $inc: { revision: 1 } },
      { session, ...MAX_MS },
    )

    return 'refreshed'
  }
  const open = await col.countDocuments({ ...owner, status: 'suggested' }, { session, ...MAX_MS })

  if (open >= MAX_SUGGESTED_AUTOPILOT_RULES) return 'unchanged'
  const meta = { status: 'suggested' as const, revision: 1, createdAt: now, updatedAt: now }

  await col.insertOne(
    { _id: id, ...owner, ...validated, ...meta, evidence, evidenceKey, purgeAt },
    { session },
  )

  return 'created'
}

/** Atomically inserts/refreshes a suggested rule under the owner's memory-control lock. */
export async function upsertSuggestedAutopilotRule(
  scope: Scope,
  input: UpsertSuggestedInput,
  now = new Date(),
): Promise<'created' | 'refreshed' | 'unchanged'> {
  const validated = validateRuleDraft(input)

  if (!validated) return 'unchanged'
  const owner = normalizeAutopilotScope(scope)

  try {
    return await runRulesTx((s) => upsertSuggestedInTx(owner, validated, input.evidence, now, s))
  } catch (error) {
    if (error instanceof AppError && error.code === 'berga_autopilot_rule_evidence_stale')
      return 'unchanged'
    throw error
  }
}

/** Atomically enables a suggested rule inside a locked tx enforcing pause, evidence, and the 12-rule cap. */
export async function enableAutopilotRuleDoc(
  scope: Scope,
  id: string,
  revision: number,
  now = new Date(),
  verify?: EnableRuleVerifier,
): Promise<AutopilotRuleDoc> {
  const owner = normalizeAutopilotScope(scope)
  const col = autopilotRulesCollection()

  return runRulesTx(async (session) => {
    const current = await col.findOne({ _id: id, ...owner }, { session, ...MAX_MS })

    if (!current) throw ruleErrors.notFound()
    if (current.status !== 'suggested' || current.revision !== revision) throw ruleErrors.conflict()
    const prefs = await lockScopePreferences(owner, current.evidence, session)

    if (verify && !(await verify(prefs, current, session))) throw ruleErrors.staleEvidence()
    const enabled = await col.countDocuments(
      { ...owner, status: 'enabled' },
      { session, ...MAX_MS },
    )

    if (enabled >= MAX_ENABLED_AUTOPILOT_RULES) throw ruleErrors.limit()
    const updated = await col.findOneAndUpdate(
      { _id: id, ...owner, status: 'suggested', revision },
      {
        $set: { status: 'enabled', enabledAt: now, updatedAt: now },
        $unset: { purgeAt: '', revokedAt: '' },
        $inc: { revision: 1 },
      },
      { session, returnDocument: 'after', ...MAX_MS },
    )

    if (!updated) throw ruleErrors.conflict()

    return updated
  })
}

export async function dismissAutopilotRuleDoc(
  scope: Scope,
  id: string,
  revision: number,
  now = new Date(),
): Promise<AutopilotRuleDoc> {
  const owner = normalizeAutopilotScope(scope)
  const purgeAt = new Date(now.getTime() + CLOSED_RULE_TTL_MS)
  const updated = await autopilotRulesCollection().findOneAndUpdate(
    { _id: id, ...owner, status: 'suggested', revision },
    { $set: { status: 'dismissed', updatedAt: now, purgeAt }, $inc: { revision: 1 } },
    { returnDocument: 'after', ...MAX_MS },
  )

  if (updated) return updated
  throw (await findAutopilotRuleDoc(owner, id)) ? ruleErrors.conflict() : ruleErrors.notFound()
}

/** Atomic restrictive kill-switch: revokes an active rule even when the caller holds a stale revision. */
export async function revokeAutopilotRuleDoc(
  scope: Scope,
  id: string,
  now = new Date(),
): Promise<AutopilotRuleDoc> {
  const owner = normalizeAutopilotScope(scope)
  const purgeAt = new Date(now.getTime() + CLOSED_RULE_TTL_MS)
  const updated = await autopilotRulesCollection().findOneAndUpdate(
    { _id: id, ...owner, status: 'enabled' },
    {
      $set: { status: 'revoked', revokedAt: now, updatedAt: now, purgeAt },
      $unset: { enabledAt: '' },
      $inc: { revision: 1 },
    },
    { returnDocument: 'after', ...MAX_MS },
  )

  if (updated) return updated
  const existing = await findAutopilotRuleDoc(owner, id)

  if (!existing) throw ruleErrors.notFound()
  if (existing.status === 'revoked') return existing
  throw ruleErrors.conflict()
}
