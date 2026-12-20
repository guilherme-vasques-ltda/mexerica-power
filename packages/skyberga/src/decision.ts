import {
  createDecisionChecks,
  OPENROUTER_DECISION_MODELS,
  isOpenRouterDecisionModel,
  createPromptChecks,
  isCommonDecisionError,
} from './decision-checks.ts'
import { bool, literal, record, union, type Infer } from './schema.ts'

export {
  OPENROUTER_DECISION_MODELS,
  isOpenRouterDecisionModel,
  type OpenRouterDecisionModel,
} from './decision-checks.ts'
export type { Risk } from './decision-checks.ts'
export const JEV_SOURCES = Object.freeze(['cloud', 'byok', 'openrouter'] as const)
export const isJevSource = literal(...JEV_SOURCES)
export type JevSource = Infer<typeof isJevSource>
export const JEV_MODELS = Object.freeze({
  cloud: 'jev-1.14.0',
  byok: 'jev-1.16.0',
  openrouter: OPENROUTER_DECISION_MODELS[0],
} as const satisfies Record<JevSource, string>)
export const isJevModel = literal(JEV_MODELS.cloud, JEV_MODELS.byok, ...OPENROUTER_DECISION_MODELS)
export type JevModel = Infer<typeof isJevModel>
export function isJevModelFor(source: unknown, model: unknown): model is JevModel {
  return source === 'openrouter'
    ? isOpenRouterDecisionModel(model)
    : isJevSource(source) && model === JEV_MODELS[source]
}
const ownKeyAvailability = literal('available', 'offline', 'missing_key', 'invalid_key')
export const isDecisionConfig = union(
  record(
    {
      source: literal('cloud'),
      consent: bool,
      availability: literal('available', 'offline', 'budget_exhausted'),
    },
    { model: literal(JEV_MODELS.cloud) },
  ),
  record(
    { source: literal('byok'), consent: bool, availability: ownKeyAvailability },
    { model: literal(JEV_MODELS.byok) },
  ),
  record(
    { source: literal('openrouter'), consent: bool, availability: ownKeyAvailability },
    { model: isOpenRouterDecisionModel },
  ),
)
export type DecisionConfig = Infer<typeof isDecisionConfig>

export const isJevKeySource = literal('byok', 'openrouter')
export type JevKeySource = Infer<typeof isJevKeySource>
export const isJevKeyStatus = record({ keySaved: bool }, { openrouterKeySaved: bool })
export type JevKeyStatus = Infer<typeof isJevKeyStatus>
export function hasJevKey(status: unknown, source: unknown): boolean {
  return (
    isJevKeyStatus(status) &&
    isJevKeySource(source) &&
    (source === 'byok' ? status.keySaved : status.openrouterKeySaved === true)
  )
}
export type OpenKeyPrompt<Settings extends JevKeyStatus = JevKeyStatus> = (
  source?: JevKeySource,
) => Promise<{ saved: boolean; settings: Settings }>
export type KeyPromptArgs = [] | [JevKeySource]

export const { isKeyPromptArgs, keyPromptSource } = createPromptChecks(isJevKeySource, 'byok')
export const { isDecisionResult, decisionRisk } = createDecisionChecks(
  isJevSource,
  isJevModel,
  isDecisionConfig,
  isCommonDecisionError,
  (source, model, code) =>
    (model === undefined || isJevModelFor(source, model)) &&
    (code !== 'budget_exhausted' || source === 'cloud'),
)
export type DecisionResult = Infer<typeof isDecisionResult>
