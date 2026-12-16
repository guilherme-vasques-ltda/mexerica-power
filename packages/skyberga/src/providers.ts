import { isErrorCode as isLegacyError } from './actions.ts'
import * as legacy from './decision.ts'
import {
  createDecisionChecks,
  createPromptChecks,
  isCommonDecisionError,
} from './decision-checks.ts'
import { bool, literal, record, refine, union, type Infer } from './schema.ts'

export {
  OPENROUTER_DECISION_MODELS,
  isOpenRouterDecisionModel,
  type OpenRouterDecisionModel,
} from './decision.ts'
export type { Risk } from './decision-checks.ts'

export const JEV_SOURCES = Object.freeze([...legacy.JEV_SOURCES, 'gemini', 'openai'] as const)
export const isJevSource = literal(...JEV_SOURCES)
export type JevSource = Infer<typeof isJevSource>
export type DecisionSource = JevSource
export const JEV_MODELS = Object.freeze({
  ...legacy.JEV_MODELS,
  gemini: 'gemini-decision-2',
  openai: 'gpt-6-luna',
} as const satisfies Record<JevSource, string>)
export const isJevModel = union(legacy.isJevModel, literal(JEV_MODELS.gemini, JEV_MODELS.openai))
export type JevModel = Infer<typeof isJevModel>
export function isJevModelFor(source: unknown, model: unknown): model is JevModel {
  return legacy.isJevSource(source)
    ? legacy.isJevModelFor(source, model)
    : isJevSource(source) && model === JEV_MODELS[source]
}

// The host pins the endpoint and credentials. Neither is configurable over IPC.
export const DECISION_PRIMITIVES = Object.freeze({
  gemini: Object.freeze(['noul', 'choice'] as const),
  openai: Object.freeze(['predicate', 'choice'] as const),
})

const availability = literal('available', 'offline', 'missing_key', 'invalid_key')
export const isDecisionConfig = union(
  legacy.isDecisionConfig,
  record(
    { source: literal('gemini'), consent: bool, availability },
    { model: literal(JEV_MODELS.gemini) },
  ),
  record(
    { source: literal('openai'), consent: bool, availability },
    { model: literal(JEV_MODELS.openai) },
  ),
)
export type DecisionConfig = Infer<typeof isDecisionConfig>

const isDirectSource = literal('gemini', 'openai')
export const isJevKeySource = union(legacy.isJevKeySource, isDirectSource)
export type JevKeySource = Infer<typeof isJevKeySource>
export const isJevKeyStatus = refine(
  record(
    { keySaved: bool },
    {
      openrouterKeySaved: bool,
      geminiKeySaved: bool,
      openaiKeySaved: bool,
      geminiMexericaKeyAvailable: bool,
      openaiMexericaKeyAvailable: bool,
      geminiOAuthOnly: bool,
      openaiOAuthOnly: bool,
    },
  ),
  (s) =>
    !(s.geminiMexericaKeyAvailable && s.geminiOAuthOnly) &&
    !(s.openaiMexericaKeyAvailable && s.openaiOAuthOnly),
)
export type JevKeyStatus = Infer<typeof isJevKeyStatus>

// Main constructs this projection from the current source, live consent and opt-in.
// Discovery alone never selects a credential. A failed selection never tries a second store.
export const isMexericaKeyReuse = record({
  source: isDirectSource,
  consent: literal(true),
  reuseMexericaKey: literal(true),
})
export type MexericaKeyReuse = Infer<typeof isMexericaKeyReuse>

export function jevKeyOrigin(
  status: unknown,
  source: unknown,
  reuse?: unknown,
): 'keychain' | 'mexerica' | null {
  if (!isJevKeyStatus(status) || !isJevKeySource(source)) return null
  if (reuse !== undefined) {
    if (!isMexericaKeyReuse(reuse) || source !== reuse.source) return null
    const available =
      source === 'gemini' ? status.geminiMexericaKeyAvailable : status.openaiMexericaKeyAvailable
    return available === true ? 'mexerica' : null
  }
  const saved = {
    byok: status.keySaved,
    openrouter: status.openrouterKeySaved,
    gemini: status.geminiKeySaved,
    openai: status.openaiKeySaved,
  }
  return saved[source] === true ? 'keychain' : null
}
export function hasJevKey(status: unknown, source: unknown, reuse?: unknown): boolean {
  return jevKeyOrigin(status, source, reuse) !== null
}
export type OpenKeyPrompt<Settings extends JevKeyStatus = JevKeyStatus> = (
  source?: JevKeySource,
) => Promise<{ saved: boolean; settings: Settings }>
export type KeyPromptArgs = [] | [JevKeySource]
export const { isKeyPromptArgs, keyPromptSource } = createPromptChecks(isJevKeySource, 'byok')

const isDirectFailure = literal('missing_key', 'invalid_key', 'failed')
export const isDecisionError = union(isCommonDecisionError, isDirectFailure)
export type DecisionError = Infer<typeof isDecisionError>
export const { isDecisionResult, decisionRisk } = createDecisionChecks(
  isJevSource,
  isJevModel,
  isDecisionConfig,
  isDecisionError,
  (source, model, code) =>
    (model === undefined || isJevModelFor(source, model)) &&
    (code !== 'budget_exhausted' || source === 'cloud') &&
    (!isDirectFailure(code) || isDirectSource(source)),
)
export type DecisionResult = Infer<typeof isDecisionResult>

// A provider result already carries its source. HUD and action errors need a self-contained code.
export const DECISION_ERRORS = Object.freeze({
  gemini: Object.freeze({
    missing_key: 'gemini_missing_key',
    invalid_key: 'gemini_invalid_key',
    unavailable: 'gemini_unavailable',
    failed: 'gemini_failed',
  } as const),
  openai: Object.freeze({
    missing_key: 'openai_missing_key',
    invalid_key: 'openai_invalid_key',
    unavailable: 'openai_unavailable',
    failed: 'openai_failed',
  } as const),
})
const isGeminiError = literal(...Object.values(DECISION_ERRORS.gemini))
const isOpenAIError = literal(...Object.values(DECISION_ERRORS.openai))
export const isErrorCode = union(isLegacyError, isGeminiError, isOpenAIError)
export type SkybergaErrorCode = Infer<typeof isErrorCode>

export function isErrorForSource(source: unknown, error: unknown): error is SkybergaErrorCode {
  if (!isJevSource(source) || !isErrorCode(error)) return false
  if (isGeminiError(error)) return source === 'gemini'
  if (isOpenAIError(error)) return source === 'openai'
  if (error === 'byok_unavailable') return source === 'byok'
  if (error === 'cloud_unavailable' || error === 'budget_exhausted') return source === 'cloud'
  return true
}

export function decisionErrorFor(source: unknown, reason: unknown): SkybergaErrorCode {
  if (!isJevSource(source)) return 'comm_error'
  if (isErrorForSource(source, reason)) return reason
  if (!isDecisionError(reason) && reason !== 'offline') return 'comm_error'
  if (reason === 'budget_exhausted') return 'comm_error'
  if (source === 'cloud') return 'cloud_unavailable'
  if (source === 'byok') return 'byok_unavailable'
  if (source === 'openrouter') return 'comm_error'
  if (isDirectFailure(reason)) return DECISION_ERRORS[source][reason]
  return DECISION_ERRORS[source][reason === 'invalid_response' ? 'failed' : 'unavailable']
}
