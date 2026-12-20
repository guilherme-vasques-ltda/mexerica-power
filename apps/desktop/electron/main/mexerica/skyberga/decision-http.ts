// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  DECISION_PRIMITIVES,
  isOpenRouterDecisionModel,
  JEV_MODELS,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  JevKeySource,
  OpenRouterDecisionModel,
} from '../../../../../../packages/skyberga/src/v1.3.ts'

export const TYPESAFE_KEY_ACCOUNT = 'TYPESAFE_API_KEY'
export const OPENROUTER_KEY_ACCOUNT = 'SKYBERGA_OPENROUTER_API_KEY'
const geminiOrigin = 'https://generativelanguage.googleapis.com'
const openaiOrigin = 'https://api.openai.com'
const providers = {
  byok: { account: TYPESAFE_KEY_ACCOUNT, url: 'https://api.typesafe.ai/v1/systemone' },
  openrouter: { account: OPENROUTER_KEY_ACCOUNT, url: 'https://openrouter.ai/api/v1/decisions' },
  gemini: { account: 'SKYBERGA_GEMINI_API_KEY', url: geminiOrigin + '/v1beta/decisions' },
  openai: { account: 'SKYBERGA_OPENAI_API_KEY', url: openaiOrigin + '/v1/decisions' },
} as const

export type DirectSource = keyof typeof DECISION_PRIMITIVES
export const isDirectSource = (source: unknown): source is DirectSource =>
  source === 'gemini' || source === 'openai'
export const jevKeyAccount = (source: JevKeySource) => providers[source].account
export const score = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 1

export function firstPartyBase(source: DirectSource, base: string): boolean {
  const origin = source === 'gemini' ? geminiOrigin : openaiOrigin
  const version = source === 'gemini' ? '/v1beta' : '/v1'

  return [origin, origin + '/', origin + version, origin + version + '/'].includes(base)
}

export function endpoint(source: JevKeySource, geminiBase?: string): string | null {
  if (source === 'gemini' && geminiBase !== undefined && !firstPartyBase(source, geminiBase))
    return null

  return providers[source].url
}

type Question = {
  instructions: string
  criteria?: Record<string, string>
}
type Questions = Record<string, Question>

export function providerModel(source: JevKeySource, openrouterModel?: OpenRouterDecisionModel) {
  if (source !== 'openrouter' || openrouterModel === undefined) return JEV_MODELS[source]
  if (!isOpenRouterDecisionModel(openrouterModel)) throw new Error('Invalid OpenRouter model')

  return openrouterModel
}

export function providerBody(
  source: JevKeySource,
  metadata: unknown,
  questions: Questions,
  openrouterModel?: OpenRouterDecisionModel,
) {
  const model = providerModel(source, openrouterModel)
  const [binary, choice] = isDirectSource(source) ? DECISION_PRIMITIVES[source] : ['noul', 'choice']
  const entries = Object.entries(questions)

  if (source === 'openai')
    return JSON.stringify({
      model,
      input: typeof metadata === 'string' ? metadata : JSON.stringify(metadata),
      questions: entries.map(([name, { instructions, criteria }]) => ({
        name,
        instructions,
        ...(criteria
          ? {
              type: choice,
              choices: Object.entries(criteria).map(([value, description]) => ({
                value,
                description,
              })),
            }
          : { type: binary }),
      })),
    })

  return JSON.stringify({
    model,
    ...(source === 'gemini'
      ? { input: typeof metadata === 'string' ? metadata : JSON.stringify(metadata) }
      : { state: metadata }),
    questions: Object.fromEntries(
      entries.map(([name, question]) => [
        name,
        { ...question, type: question.criteria ? choice : binary },
      ]),
    ),
  })
}

export function sendDecision(
  send: typeof fetch,
  url: string,
  source: JevKeySource,
  key: string,
  body: string,
  signal: AbortSignal,
) {
  return send(url, {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal,
    body,
    headers: {
      ...(source === 'gemini' ? { 'x-goog-api-key': key } : { authorization: 'Bearer ' + key }),
      'content-type': 'application/json',
    },
  })
}

export async function invalidGeminiApiKey(source: JevKeySource, response: Response) {
  if (source !== 'gemini' || response.status !== 400) return false
  const body = (await response.json().catch(() => null)) as {
    error?: { details?: { reason?: unknown }[] }
  } | null

  return (
    Array.isArray(body?.error?.details) &&
    body.error.details.some((detail) => detail?.reason === 'API_KEY_INVALID')
  )
}

type Answer = {
  type?: unknown
  name?: unknown
  choice?: unknown
  confidence?: unknown
  noul?: unknown
  probability?: unknown
  probabilities?: unknown
}

export function providerAnswers(
  source: JevKeySource,
  value: unknown,
  expected: readonly string[],
  openrouterModel?: OpenRouterDecisionModel,
): Record<string, Answer> | null {
  if (!value || typeof value !== 'object') return null
  const requested = providerModel(source, openrouterModel)
  const { model, answers } = value as { model?: unknown; answers?: unknown }
  // Gemini's documented REST response omits the model. The request names it on a pinned endpoint.
  const validModel =
    (source === 'gemini' && model === undefined) ||
    model === requested ||
    (source === 'openrouter' &&
      typeof model === 'string' &&
      model.startsWith(requested) &&
      /^-\d{8}$/.test(model.slice(requested.length)))

  if (!validModel || !answers || typeof answers !== 'object') return null
  if (source === 'openai') {
    if (!Array.isArray(answers) || answers.length !== expected.length) return null
    const named = new Map<string, Answer>()

    for (const raw of answers as unknown[]) {
      if (!raw || typeof raw !== 'object') return null
      const answer = raw as Answer

      if (
        typeof answer.name !== 'string' ||
        !expected.includes(answer.name) ||
        named.has(answer.name)
      )
        return null
      named.set(answer.name, answer)
    }

    return Object.fromEntries(named)
  }

  if (Array.isArray(answers)) return null

  return answers as Record<string, Answer>
}

export function binaryProbability(source: JevKeySource, answer?: Answer): number | undefined {
  const primitive = isDirectSource(source) ? DECISION_PRIMITIVES[source][0] : 'noul'
  const value = source === 'openai' ? answer?.probability : answer?.noul

  return answer?.type === primitive && score(value) ? value : undefined
}

export function choiceConfidence(source: JevKeySource, answer: Answer, choices: string[]) {
  if (answer.type !== 'choice' || !score(answer.confidence) || typeof answer.choice !== 'string')
    return undefined
  if (!choices.includes(answer.choice)) return undefined
  if (source === 'byok' || (source === 'openrouter' && answer.probabilities === undefined))
    return answer.confidence
  const raw = answer.probabilities
  const pairs: [unknown, unknown][] =
    source === 'openai'
      ? Array.isArray(raw)
        ? raw.map((entry: { value?: unknown; probability?: unknown } | null) => [
            entry?.value,
            entry?.probability,
          ])
        : []
      : raw && typeof raw === 'object' && !Array.isArray(raw)
        ? Object.entries(raw)
        : []
  const probs = new Map(pairs)
  const chosen = probs.get(answer.choice)

  if (
    pairs.length !== choices.length ||
    probs.size !== choices.length ||
    !score(chosen) ||
    !choices.every((key) => score(probs.get(key)))
  )
    return undefined
  const total = choices.reduce((sum, key) => sum + Number(probs.get(key)), 0)

  // The APIs can round individual calibrated probabilities in JSON.
  // Allow only the floating-point error of the additions at the inclusive endpoints.
  if (Math.abs(total - 1) > 0.005 + choices.length * Number.EPSILON) return undefined
  if (choices.some((key) => key !== answer.choice && Number(probs.get(key)) >= chosen)) return 0

  return Math.min(answer.confidence, chosen)
}
