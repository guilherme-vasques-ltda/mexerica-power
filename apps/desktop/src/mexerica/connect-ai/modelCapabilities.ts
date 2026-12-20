// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a connection is known to allow, kept apart: connected, model available, tools proven.
// Only limits an official source states live here; everything else stays "not verified".

import { connectAiProviderFor } from './catalog.ts'

import type { CompatibleProtocol } from '../compatible-provider-types.ts'

type Route = { baseUrl: string; protocol: CompatibleProtocol }

/**
 * `retired`: the provider shut the model down. `tools-elsewhere`: on this route the model
 * answers text but calls tools only through another API. `no-reasoning`: on this route the
 * model works only with reasoning turned off.
 */
export type ModelLimit = 'retired' | 'tools-elsewhere' | 'no-reasoning'

const dated = (name: string) =>
  new RegExp(`^${name.replaceAll('.', '\\.')}(?:-\\d{4}-\\d{2}-\\d{2})?$`, 'u')

const OPENAI_RETIRED: readonly { model: RegExp; on: string }[] = [
  { model: dated('gpt-5-mini'), on: '2026-12-11' },
]
const OPENAI_TOOLS_ELSEWHERE = [
  'gpt-6.3-astra',
  'gpt-6.2-astra',
  'gpt-6.2-sol',
  'gpt-6.1-terra',
].map(dated)
const OPENAI_NO_REASONING = [dated('gpt-6-luna')]

/** The official OpenAI address through Chat Completions, the only route these limits cover. */
const officialOpenAiChat = ({ baseUrl, protocol }: Route) =>
  protocol === 'openai-chat' && connectAiProviderFor(baseUrl)?.id === 'openai'

export function modelLimit(route: Route, model: string, now = Date.now()): ModelLimit | undefined {
  if (!model || !officialOpenAiChat(route)) return
  if (OPENAI_RETIRED.some((row) => row.model.test(model) && now >= Date.parse(row.on)))
    return 'retired'
  if (OPENAI_TOOLS_ELSEWHERE.some((rule) => rule.test(model))) return 'tools-elsewhere'
  if (OPENAI_NO_REASONING.some((rule) => rule.test(model))) return 'no-reasoning'
}

/** The listed models a person can still choose: retired ones never show. */
export const choosableModels = (route: Route, models: readonly string[], now = Date.now()) =>
  models.filter((model) => modelLimit(route, model, now) !== 'retired')

/** Whether a tool test could prove anything: a model that cannot call tools here is never sent one. */
export const toolTestAllowed = (limit: ModelLimit | undefined) =>
  limit !== 'retired' && limit !== 'tools-elsewhere'

export type CheckStatus =
  | 'ok'
  | 'key'
  | 'restricted'
  | 'unreached'
  | 'api'
  | 'unverified'
  | 'unsupported'
  | 'retired'
  | 'route'
  | 'cancelled'
  | 'checking'

export type Level = 'yes' | 'limited' | 'no' | 'unverified' | 'checking'
export type Fact = { level: Level; reason: string }
export type CapabilitySummary = { connected: Fact; model: Fact; tools: Fact }

/**
 * A plan or subscription account is not an API key: it is connected by signing in, and no key
 * check here says anything about the models or tools it gets.
 */
export function capabilitySummary(
  input:
    | { via: 'account' }
    | {
        via: 'key'
        key?: CheckStatus
        listed?: readonly string[]
        list?: CheckStatus
        model: string
        limit?: ModelLimit
        tools?: CheckStatus
      },
): CapabilitySummary {
  if (input.via === 'account')
    return {
      connected: { level: 'yes', reason: 'account' },
      model: { level: 'unverified', reason: 'account' },
      tools: { level: 'unverified', reason: 'account' },
    }

  return {
    connected: connected(input.key),
    model: modelFact(input.model, input.limit, input.listed, input.list),
    tools: toolsFact(input.model, input.limit, input.key, input.tools),
  }
}

const CONNECTED: Partial<Record<CheckStatus, Fact>> = {
  ok: { level: 'yes', reason: 'key-accepted' },
  restricted: { level: 'limited', reason: 'key-restricted' },
  key: { level: 'no', reason: 'key-refused' },
  checking: { level: 'checking', reason: 'checking' },
  unverified: { level: 'unverified', reason: 'key-public' },
}

const connected = (key?: CheckStatus): Fact =>
  (key ? CONNECTED[key] : undefined) ?? { level: 'unverified', reason: 'not-checked' }

function modelFact(
  model: string,
  limit?: ModelLimit,
  listed?: readonly string[],
  list?: CheckStatus,
): Fact {
  if (list === 'checking') return { level: 'checking', reason: 'checking' }
  if (!model) return { level: 'unverified', reason: 'no-model' }
  if (limit === 'retired') return { level: 'no', reason: 'retired' }
  if (listed?.includes(model)) return { level: 'yes', reason: 'listed' }
  if (list === 'restricted') return { level: 'unverified', reason: 'list-restricted' }

  return { level: 'unverified', reason: listed ? 'not-listed' : 'not-checked' }
}

function toolsFact(
  model: string,
  limit?: ModelLimit,
  key?: CheckStatus,
  tools?: CheckStatus,
): Fact {
  if (limit === 'retired') return { level: 'no', reason: 'retired' }
  if (limit === 'tools-elsewhere' || tools === 'route') return { level: 'no', reason: 'route' }
  if (key === 'key') return { level: 'no', reason: 'key-refused' }
  if (tools === 'checking') return { level: 'checking', reason: 'checking' }
  if (tools === 'ok')
    return { level: 'yes', reason: limit === 'no-reasoning' ? 'proven-no-reasoning' : 'proven' }
  if (tools === 'unsupported') return { level: 'no', reason: 'not-requested' }
  if (limit === 'no-reasoning') return { level: 'limited', reason: 'no-reasoning' }

  return { level: 'unverified', reason: model ? 'not-tested' : 'no-model' }
}
