// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { collectQuotes, verifiedQuotes } from '../memory-control/evidence'
import { preferences } from '../memory-control/settings'

import { completeViaMexericaAi } from './autopilot-gateway'
import {
  MAX_ENABLED_AUTOPILOT_RULES,
  ruleErrors,
  toAutopilotRuleView,
  toEvidencePointers,
  toRuleEvidenceDoc,
  validateRuleDraft,
} from './autopilot-rules-policy'
import {
  dismissAutopilotRuleDoc,
  enableAutopilotRuleDoc,
  findAutopilotRuleDoc,
  listAutopilotRuleDocs,
  revokeAutopilotRuleDoc,
  upsertSuggestedAutopilotRule,
} from './autopilot-rules-store'
import { MAX_MINED_QUOTES, mineRuleCandidates } from './autopilot-rules-suggest'
import { normalizeAutopilotScope } from './autopilot-settings-policy'

import type {
  AutopilotRuleDecision,
  AutopilotRuleDoc,
  AutopilotRuleEvidenceDoc,
  AutopilotRuleView,
} from './autopilot-rules-policy'
import type { EnableRuleVerifier, UpsertSuggestedInput } from './autopilot-rules-store'
import type { Scope } from './proposal-store'
import type { Pointer, Quote } from '../memory-control/evidence'
import type { Owner, Preferences } from '../memory-control/settings'
import type { ClientSession } from 'mongodb'

export const SUGGEST_COOLDOWN_MS = 30_000
const MAX_COOLDOWN_ENTRIES = 2_000
const suggestCooldownUntil = new Map<string, number>()

export function resetAutopilotRuleSuggestCooldown(): void {
  suggestCooldownUntil.clear()
}

export type AutopilotRulesListView = {
  rules: AutopilotRuleView[]
  maxEnabled: number
  memoryPaused: boolean
}

export type AutopilotRulesSuggestResult = AutopilotRulesListView & { suggested: number }
export type AutopilotRuleAnswerResult = { ok: true; rule: AutopilotRuleView }

export type AutopilotRulesStoreDeps = {
  list: (scope: Scope) => Promise<AutopilotRuleDoc[]>
  findOne: (scope: Scope, id: string) => Promise<AutopilotRuleDoc | null>
  upsertSuggested: (
    scope: Scope,
    input: UpsertSuggestedInput,
    now: Date,
  ) => Promise<'created' | 'refreshed' | 'unchanged'>
  enable: (
    scope: Scope,
    id: string,
    revision: number,
    now: Date,
    verify?: EnableRuleVerifier,
  ) => Promise<AutopilotRuleDoc>
  dismiss: (scope: Scope, id: string, revision: number, now: Date) => Promise<AutopilotRuleDoc>
  revoke: (scope: Scope, id: string, now: Date) => Promise<AutopilotRuleDoc>
}

export type AutopilotRulesDeps = {
  now: () => Date
  readMemoryPreferences: (owner: Owner) => Promise<Preferences>
  collectQuotes: (owner: Owner, prefs: Preferences, sources: string[]) => Promise<Quote[]>
  verifiedQuotes: (
    owner: Owner,
    prefs: Preferences,
    refs: Pointer[],
    session?: ClientSession,
  ) => Promise<Quote[] | undefined>
  completeViaGateway: (
    scope: Scope,
    systemPrompt: string,
    userPrompt: string,
    signal: AbortSignal,
  ) => Promise<string | null>
  timeoutMs?: number
  suggestCooldownMs?: number
  store: Partial<AutopilotRulesStoreDeps>
}

const defaultStore: AutopilotRulesStoreDeps = {
  list: listAutopilotRuleDocs,
  findOne: findAutopilotRuleDoc,
  upsertSuggested: upsertSuggestedAutopilotRule,
  enable: enableAutopilotRuleDoc,
  dismiss: dismissAutopilotRuleDoc,
  revoke: revokeAutopilotRuleDoc,
}

const defaultDeps: AutopilotRulesDeps = {
  now: () => new Date(),
  readMemoryPreferences: preferences,
  collectQuotes,
  verifiedQuotes,
  completeViaGateway: completeViaMexericaAi,
  store: {},
}

function resolveDeps(overrides: Partial<AutopilotRulesDeps> = {}) {
  const deps: AutopilotRulesDeps = { ...defaultDeps, ...overrides }

  return { deps, store: { ...defaultStore, ...deps.store } }
}

function claimSuggestCooldown(scope: Scope, nowMs: number, cooldownMs: number): void {
  if (cooldownMs <= 0) return
  if (suggestCooldownUntil.size >= MAX_COOLDOWN_ENTRIES) {
    for (const [key, until] of suggestCooldownUntil) {
      if (until <= nowMs) suggestCooldownUntil.delete(key)
    }
  }
  const key = `${scope.teamId}:${scope.userId}`
  const until = suggestCooldownUntil.get(key)

  if (until !== undefined && until > nowMs) throw ruleErrors.suggestCooldown()
  suggestCooldownUntil.set(key, nowMs + cooldownMs)
}

async function liveEvidenceForDoc(
  owner: Scope,
  doc: AutopilotRuleDoc,
  prefs: Preferences,
  deps: AutopilotRulesDeps,
): Promise<AutopilotRuleEvidenceDoc[]> {
  const pointers = toEvidencePointers(doc.evidence)

  if (!pointers) return []
  // Ignore pause when rendering saved rules so deleted/shared/excluded sources are still stripped.
  const activePrefs: Preferences = { ...prefs, paused: false }
  const all = await deps.verifiedQuotes(owner, activePrefs, pointers)

  if (all?.length === pointers.length) return all.map(toRuleEvidenceDoc)
  if (pointers.length <= 1) return []
  const kept: AutopilotRuleEvidenceDoc[] = []

  for (const pointer of pointers) {
    const one = await deps.verifiedQuotes(owner, activePrefs, [pointer])

    if (one?.[0]) kept.push(toRuleEvidenceDoc(one[0]))
  }

  return kept
}

async function buildListView(
  owner: Scope,
  docs: AutopilotRuleDoc[],
  prefs: Preferences,
  deps: AutopilotRulesDeps,
): Promise<AutopilotRulesListView> {
  const hydrated = await Promise.all(
    docs.map(async (doc) => {
      const liveEvidence = await liveEvidenceForDoc(owner, doc, prefs, deps)

      if (doc.status === 'suggested' && !liveEvidence.length) return null

      return toAutopilotRuleView({ ...doc, evidence: liveEvidence })
    }),
  )

  return {
    rules: hydrated.filter((entry): entry is AutopilotRuleView => entry !== null),
    maxEnabled: MAX_ENABLED_AUTOPILOT_RULES,
    memoryPaused: prefs.paused,
  }
}

export async function listAutopilotRules(
  scope: Scope,
  overrides: Partial<AutopilotRulesDeps> = {},
): Promise<AutopilotRulesListView> {
  const owner = normalizeAutopilotScope(scope)
  const { deps, store } = resolveDeps(overrides)
  const [docs, prefs] = await Promise.all([store.list(owner), deps.readMemoryPreferences(owner)])

  return buildListView(owner, docs, prefs, deps)
}

/** Mines recent verified private owner quotes into conservative operational rule suggestions (never auto-enabled). */
export async function suggestAutopilotRules(
  scope: Scope,
  locale = 'en',
  overrides: Partial<AutopilotRulesDeps> = {},
): Promise<AutopilotRulesSuggestResult> {
  const owner = normalizeAutopilotScope(scope)
  const { deps, store } = resolveDeps(overrides)
  const prefs = await deps.readMemoryPreferences(owner)

  if (prefs.paused) throw ruleErrors.memoryPaused()
  const collected = await deps.collectQuotes(owner, prefs, [])
  const recentQuotes = collected.slice(-MAX_MINED_QUOTES)

  if (!recentQuotes.length) {
    return { suggested: 0, ...(await buildListView(owner, await store.list(owner), prefs, deps)) }
  }
  claimSuggestCooldown(owner, deps.now().getTime(), deps.suggestCooldownMs ?? SUGGEST_COOLDOWN_MS)
  const candidates = await mineRuleCandidates(owner, recentQuotes, locale, {
    completeViaGateway: deps.completeViaGateway,
    ...(deps.timeoutMs !== undefined ? { timeoutMs: deps.timeoutMs } : {}),
  })
  let suggested = 0
  const now = deps.now()

  for (const candidate of candidates) {
    const livePrefs = await deps.readMemoryPreferences(owner)

    if (livePrefs.paused) throw ruleErrors.memoryPaused()
    const pointers = candidate.refs
      .map((index) => recentQuotes[index]?.pointer)
      .filter((pointer): pointer is Pointer => pointer !== undefined)

    if (pointers.length !== candidate.refs.length) continue
    const verified = await deps.verifiedQuotes(owner, livePrefs, pointers)

    if (verified?.length !== pointers.length) continue
    const outcome = await store.upsertSuggested(
      owner,
      {
        kind: candidate.kind,
        title: candidate.title,
        instruction: candidate.instruction,
        evidence: verified.map(toRuleEvidenceDoc),
      },
      now,
    )

    if (outcome === 'created') suggested += 1
  }
  const [docs, finalPrefs] = await Promise.all([
    store.list(owner),
    deps.readMemoryPreferences(owner),
  ])

  return { suggested, ...(await buildListView(owner, docs, finalPrefs, deps)) }
}

export async function answerAutopilotRule(
  scope: Scope,
  id: string,
  input: { revision: number; decision: AutopilotRuleDecision },
  overrides: Partial<AutopilotRulesDeps> = {},
): Promise<AutopilotRuleAnswerResult> {
  const owner = normalizeAutopilotScope(scope)
  const { deps, store } = resolveDeps(overrides)
  const now = deps.now()

  if (input.decision === 'revoke') {
    const revoked = await store.revoke(owner, id, now)

    return { ok: true, rule: toAutopilotRuleView({ ...revoked, evidence: [] }) }
  }
  if (input.decision === 'dismiss') {
    const dismissed = await store.dismiss(owner, id, input.revision, now)

    return { ok: true, rule: toAutopilotRuleView({ ...dismissed, evidence: [] }) }
  }
  const doc = await store.findOne(owner, id)

  if (!doc) throw ruleErrors.notFound()
  if (doc.status !== 'suggested' || doc.revision !== input.revision) throw ruleErrors.conflict()
  if (!validateRuleDraft(doc)) throw ruleErrors.staleEvidence()
  const prefs = await deps.readMemoryPreferences(owner)

  if (prefs.paused) throw ruleErrors.memoryPaused()
  const pointers = toEvidencePointers(doc.evidence)

  if (!pointers) throw ruleErrors.staleEvidence()
  const verified = await deps.verifiedQuotes(owner, prefs, pointers)

  if (verified?.length !== pointers.length) throw ruleErrors.staleEvidence()
  const verifyInTx: EnableRuleVerifier = async (livePrefs, liveDoc, session) => {
    if (!validateRuleDraft(liveDoc)) return false
    const livePointers = toEvidencePointers(liveDoc.evidence)

    if (!livePointers) return false
    const checked = await deps.verifiedQuotes(owner, livePrefs, livePointers, session)

    return checked?.length === livePointers.length
  }
  const enabled = await store.enable(owner, id, input.revision, now, verifyInTx)

  return { ok: true, rule: toAutopilotRuleView(enabled) }
}
