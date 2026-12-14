// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'

import { collectQuotes, verifiedQuotes } from '../memory-control/evidence'
import { preferences } from '../memory-control/settings'

import { completeViaMexericaAi } from './autopilot-gateway'
import {
  MAX_ENABLED_AUTOPILOT_RULES,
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
  AutopilotRuleView,
} from './autopilot-rules-policy'
import type { UpsertSuggestedInput } from './autopilot-rules-store'
import type { Scope } from './proposal-store'
import type { Pointer, Quote } from '../memory-control/evidence'
import type { Owner, Preferences } from '../memory-control/settings'

export type AutopilotRulesListView = {
  rules: AutopilotRuleView[]
  maxEnabled: number
  memoryPaused: boolean
}

export type AutopilotRulesSuggestResult = AutopilotRulesListView & {
  suggested: number
}

export type AutopilotRuleAnswerResult = {
  ok: true
  rule: AutopilotRuleView
}

export type AutopilotRulesStoreDeps = {
  list: (scope: Scope) => Promise<AutopilotRuleDoc[]>
  findOne: (scope: Scope, id: string) => Promise<AutopilotRuleDoc | null>
  upsertSuggested: (
    scope: Scope,
    input: UpsertSuggestedInput,
    now: Date,
  ) => Promise<'created' | 'refreshed' | 'unchanged'>
  enable: (scope: Scope, id: string, revision: number, now: Date) => Promise<AutopilotRuleDoc>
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
  ) => Promise<Quote[] | undefined>
  completeViaGateway: (
    scope: Scope,
    systemPrompt: string,
    userPrompt: string,
    signal: AbortSignal,
  ) => Promise<string | null>
  timeoutMs?: number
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

const memoryPausedError = () =>
  new AppError(
    409,
    'berga_autopilot_memory_paused',
    'Memory learning is paused. Resume it before suggesting or enabling operational rules.',
  )

const staleEvidenceError = () =>
  new AppError(
    409,
    'berga_autopilot_rule_evidence_stale',
    'The source quotes for this rule are no longer eligible. Refresh suggestions and retry.',
  )

const ruleNotFoundError = () => new AppError(404, 'not_found', 'Operational rule not found.')
const ruleConflictError = () =>
  new AppError(409, 'conflict', 'The operational rule changed. Reload and retry.')

function resolveDeps(overrides: Partial<AutopilotRulesDeps> = {}) {
  const deps: AutopilotRulesDeps = { ...defaultDeps, ...overrides }
  const store: AutopilotRulesStoreDeps = { ...defaultStore, ...deps.store }

  return { deps, store }
}

export async function listAutopilotRules(
  scope: Scope,
  overrides: Partial<AutopilotRulesDeps> = {},
): Promise<AutopilotRulesListView> {
  const normalized = normalizeAutopilotScope(scope)
  const { deps, store } = resolveDeps(overrides)
  const [docs, prefs] = await Promise.all([
    store.list(normalized),
    deps.readMemoryPreferences(normalized),
  ])

  return {
    rules: docs.map(toAutopilotRuleView),
    maxEnabled: MAX_ENABLED_AUTOPILOT_RULES,
    memoryPaused: prefs.paused,
  }
}

/** Mines recent verified private owner quotes into conservative operational rule suggestions (never auto-enabled). */
export async function suggestAutopilotRules(
  scope: Scope,
  locale = 'en',
  overrides: Partial<AutopilotRulesDeps> = {},
): Promise<AutopilotRulesSuggestResult> {
  const normalized = normalizeAutopilotScope(scope)
  const { deps, store } = resolveDeps(overrides)
  const prefs = await deps.readMemoryPreferences(normalized)

  if (prefs.paused) throw memoryPausedError()
  const collected = await deps.collectQuotes(normalized, prefs, [])
  const recentQuotes = collected.slice(-MAX_MINED_QUOTES)

  if (!recentQuotes.length) {
    const docs = await store.list(normalized)

    return {
      suggested: 0,
      rules: docs.map(toAutopilotRuleView),
      maxEnabled: MAX_ENABLED_AUTOPILOT_RULES,
      memoryPaused: false,
    }
  }
  const candidates = await mineRuleCandidates(normalized, recentQuotes, locale, {
    completeViaGateway: deps.completeViaGateway,
    ...(deps.timeoutMs !== undefined ? { timeoutMs: deps.timeoutMs } : {}),
  })
  const livePrefs = await deps.readMemoryPreferences(normalized)

  if (livePrefs.paused) throw memoryPausedError()
  let suggested = 0
  const now = deps.now()

  for (const candidate of candidates) {
    const pointers = candidate.refs
      .map((index) => recentQuotes[index]?.pointer)
      .filter((pointer): pointer is Pointer => pointer !== undefined)

    if (pointers.length !== candidate.refs.length) continue
    const verified = await deps.verifiedQuotes(normalized, livePrefs, pointers)

    if (verified?.length !== pointers.length) continue
    const outcome = await store.upsertSuggested(
      normalized,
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
  const docs = await store.list(normalized)

  return {
    suggested,
    rules: docs.map(toAutopilotRuleView),
    maxEnabled: MAX_ENABLED_AUTOPILOT_RULES,
    memoryPaused: false,
  }
}

export async function answerAutopilotRule(
  scope: Scope,
  id: string,
  input: { revision: number; decision: AutopilotRuleDecision },
  overrides: Partial<AutopilotRulesDeps> = {},
): Promise<AutopilotRuleAnswerResult> {
  const normalized = normalizeAutopilotScope(scope)
  const { deps, store } = resolveDeps(overrides)
  const now = deps.now()

  if (input.decision === 'revoke') {
    const revoked = await store.revoke(normalized, id, now)

    return { ok: true, rule: toAutopilotRuleView(revoked) }
  }
  if (input.decision === 'dismiss') {
    const dismissed = await store.dismiss(normalized, id, input.revision, now)

    return { ok: true, rule: toAutopilotRuleView(dismissed) }
  }
  const doc = await store.findOne(normalized, id)

  if (!doc) throw ruleNotFoundError()
  if (doc.status !== 'suggested' || doc.revision !== input.revision) throw ruleConflictError()
  if (!validateRuleDraft(doc)) throw staleEvidenceError()
  const prefs = await deps.readMemoryPreferences(normalized)

  if (prefs.paused) throw memoryPausedError()
  const pointers = toEvidencePointers(doc.evidence)

  if (!pointers) throw staleEvidenceError()
  const verified = await deps.verifiedQuotes(normalized, prefs, pointers)

  if (verified?.length !== pointers.length) throw staleEvidenceError()
  const enabled = await store.enable(normalized, id, input.revision, now)

  return { ok: true, rule: toAutopilotRuleView(enabled) }
}
