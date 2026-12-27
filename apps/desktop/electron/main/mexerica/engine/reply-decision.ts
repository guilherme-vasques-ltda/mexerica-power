import {
  JEV_MODELS,
  OPENROUTER_DECISION_MODELS,
  isOpenRouterDecisionModel,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import {
  CONNECT_AI_BASE_URLS,
  WORKERS_AI_ENDPOINT,
  normalizeConnectAiEndpoint,
} from '../../../../shared/mexerica/connect-ai-endpoints.ts'
import {
  binaryProbability,
  endpoint,
  providerAnswers,
  providerBody,
  sendDecision,
} from '../skyberga/decision-http.ts'

import type { Binding, Sources } from './bindings.ts'
import type { Identity } from './profile.ts'
import type { JevKeySource } from '../../../../../../packages/skyberga/src/v1.3.ts'

type Options = Pick<Sources, 'cards' | 'quickDecision'>
type Route = {
  id: string
  model: string
  source: JevKeySource
  gateway?: 'vercel' | 'workers'
  url: string
  key: () => Promise<string | null>
}

/** Only an existing, personal connection can supply a destination and its matching key. */
function routes(binding: Binding, identity: Identity, options: Options): Route[] {
  if (binding.kind === 'vault' || binding.kind === 'managed') return []
  const direct = binding.kind === 'card' ? options.cards?.resolve(identity.owner, binding) : binding
  const result: Route[] = []
  const quick = options.quickDecision?.(identity)

  if (quick) {
    const url = endpoint(quick.source)

    const names = {
      byok: 'TypeSafe AI',
      openrouter: 'OpenRouter',
      gemini: 'Gemini',
      openai: 'OpenAI',
    }

    if (url)
      result.push({ ...quick, id: ['Skyberga', names[quick.source], quick.model].join(' · '), url })
  }
  if (!direct || direct.protocol !== 'openai-chat') return result

  const { key } = direct
  const baseUrl = normalizeConnectAiEndpoint(direct.baseUrl)
  const read = typeof key === 'string' ? () => Promise.resolve(key) : key
  const add = (
    source: JevKeySource,
    model: string,
    url = endpoint(source),
    gateway?: Route['gateway'],
  ) => {
    if (url) result.push({ id: model, model, source, url, key: read, gateway })
  }

  const providerBaseUrl = normalizeConnectAiEndpoint(baseUrl)

  if (providerBaseUrl === CONNECT_AI_BASE_URLS.openrouter) {
    for (const model of OPENROUTER_DECISION_MODELS) add('openrouter', model)
  } else if (providerBaseUrl === CONNECT_AI_BASE_URLS.openai) add('openai', JEV_MODELS.openai)
  else if (providerBaseUrl === CONNECT_AI_BASE_URLS.google) add('gemini', JEV_MODELS.gemini)
  else if (providerBaseUrl === CONNECT_AI_BASE_URLS.vercel) {
    for (const model of [
      'typesafe-ai/jev-1.16.0',
      'google/gemini-decision-2',
      'openai/gpt-6-luna-decisions',
    ])
      add('openai', model, baseUrl + '/decisions', 'vercel')
  } else if (WORKERS_AI_ENDPOINT.test(providerBaseUrl))
    add('gemini', 'google/gemini-decision-2', baseUrl.replace(/\/v1$/u, '/run'), 'workers')

  return result
}

export function decisionModels(binding: Binding, identity: Identity, options: Options) {
  return routes(binding, identity, options).map(({ id }) => id)
}

type Question = { id: string; instructions: string; prompt: string; signal: AbortSignal }

/** The ordinary chat worker never sees a classifier request, response or credential. */
export async function classify(
  binding: Binding,
  identity: Identity,
  options: Options,
  check: () => void,
  { id, instructions, prompt, signal }: Question,
  send = fetch,
) {
  check()
  const route = routes(binding, identity, options).find((one) => one.id === id)

  if (!route || signal.aborted) return false
  const { model, source, url, gateway } = route
  const selected = source === 'openrouter' && isOpenRouterDecisionModel(model) ? model : undefined

  if (source === 'openrouter' ? !selected : !gateway && model !== JEV_MODELS[source]) return false
  const conversation: unknown = JSON.parse(prompt)

  if (!Array.isArray(conversation) || !conversation.length || conversation.length > 6) return false
  const questions = { suggest: { instructions } }
  let body = providerBody(source, { conversation }, questions, selected)

  if (gateway === 'vercel')
    body = JSON.stringify({
      model,
      input: prompt,
      questions: [{ name: 'suggest', type: 'predicate', instructions }],
    })
  if (gateway === 'workers')
    body = JSON.stringify({
      model,
      input: { input: prompt, questions: { suggest: { type: 'noul', instructions } } },
    })

  const key = await route.key()

  check()
  if (!key || signal.aborted) return false
  const response = await sendDecision(send, url, gateway ? 'openai' : source, key, body, signal)

  if (!response.ok || signal.aborted) return false
  const data = (await response.json()) as { model?: unknown; answers?: unknown; result?: unknown }

  check()
  if (signal.aborted) return false
  let score: number | undefined

  if (gateway === 'vercel') {
    if (
      data.model !== model ||
      !Array.isArray(data.answers) ||
      data.answers.length !== 1 ||
      data.answers[0]?.name !== 'suggest'
    )
      return false
    score = binaryProbability('openai', data.answers[0])
  } else if (gateway === 'workers') {
    const result = (data.result ?? data) as {
      model?: unknown
      answers?: { suggest?: Parameters<typeof binaryProbability>[1] }
    }

    if (result.model !== undefined && result.model !== model) return false
    score = binaryProbability('gemini', result.answers?.suggest)
  } else {
    const answers = providerAnswers(source, data, ['suggest'], selected)

    score = binaryProbability(source, answers?.suggest)
  }

  // Only the OpenRouter Gemini combination has been calibrated for this question.
  return (
    score !== undefined &&
    score >= (source === 'openrouter' && model === 'google/gemini-decision-2' ? 0.35 : 0.5)
  )
}
