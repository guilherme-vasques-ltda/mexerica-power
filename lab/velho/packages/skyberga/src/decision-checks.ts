import {
  finite,
  id,
  literal,
  record,
  refine,
  scope,
  union,
  type Guard,
  type Infer,
} from './schema.ts'

export function createPromptChecks<S extends string>(isJevKeySource: Guard<S>, defaultSource: S) {
  type KeyPromptArgs = [] | [S]
  function isKeyPromptArgs(args: unknown): args is KeyPromptArgs {
    return (
      Array.isArray(args) &&
      Reflect.ownKeys(args).length === args.length + 1 &&
      (args.length === 0 ||
        (args.length === 1 && Object.hasOwn(args, 0) && isJevKeySource(args[0])))
    )
  }
  function keyPromptSource(args: unknown): S | null {
    return isKeyPromptArgs(args) ? (args[0] ?? defaultSource) : null
  }

  return { isKeyPromptArgs, keyPromptSource }
}

export const OPENROUTER_DECISION_MODELS = Object.freeze([
  'typesafe/jev-1.14',
  'google/gemini-decision-2',
] as const)
export const isOpenRouterDecisionModel = literal(...OPENROUTER_DECISION_MODELS)
export type OpenRouterDecisionModel = Infer<typeof isOpenRouterDecisionModel>

const risk = literal('allow', 'approval', 'deny')
export type Risk = Infer<typeof risk>
const confidence = refine(finite, (n) => n >= 0 && n <= 1)

export const isCommonDecisionError = literal(
  'unavailable',
  'consent_required',
  'budget_exhausted',
  'timeout',
  'invalid_response',
)

export function createDecisionChecks<
  S extends string,
  M extends string,
  E extends string,
  C extends { source: string; model?: string; consent: boolean; availability: string },
>(
  isJevSource: Guard<S>,
  isJevModel: Guard<M>,
  isDecisionConfig: Guard<C>,
  isCode: Guard<E>,
  matches: (source: S, model: M | undefined, code: E | undefined) => boolean,
) {
  const context = { ...scope, requestId: id, source: isJevSource }
  const isDecisionResult = refine(
    union(
      record(
        {
          ...context,
          status: literal('decided'),
          confidence,
          risk,
          candidateId: union(id, literal(null)),
        },
        { model: isJevModel },
      ),
      record(
        {
          ...context,
          status: literal('abstained'),
          confidence,
          reason: literal('low_confidence', 'no_match', 'ambiguous'),
        },
        { model: isJevModel },
      ),
      record(
        {
          ...context,
          status: literal('error'),
          code: isCode,
        },
        { model: isJevModel },
      ),
    ),
    (result) =>
      matches(result.source, result.model, result.status === 'error' ? result.code : undefined),
  )
  // Only call for an ambiguity that requires Jev. A local deterministic winner needs no request.
  function decisionRisk(
    floor: Risk,
    config: C,
    pending: { sessionId: string; generation: number; requestId: string; minConfidence: number },
    result: unknown,
  ): Risk {
    if (
      !risk(floor) ||
      floor === 'deny' ||
      !isDecisionConfig(config) ||
      !config.consent ||
      config.availability !== 'available' ||
      !isDecisionResult(result) ||
      result.source !== config.source ||
      (config.source === 'openrouter' &&
        (config.model ?? OPENROUTER_DECISION_MODELS[0]) !==
          (result.model ?? OPENROUTER_DECISION_MODELS[0])) ||
      result.status !== 'decided' ||
      result.sessionId !== pending.sessionId ||
      result.generation !== pending.generation ||
      result.requestId !== pending.requestId ||
      !confidence(pending.minConfidence) ||
      result.confidence < pending.minConfidence ||
      result.risk === 'deny'
    )
      return 'deny'
    return floor === 'approval' || result.risk === 'approval' ? 'approval' : 'allow'
  }

  return { isDecisionResult, decisionRisk }
}
