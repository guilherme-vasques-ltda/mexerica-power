import { readFileSync } from 'node:fs'
import path from 'node:path'

/*
 * What IA do Mexerica puts in front of OpenCode: the route names the server offers, and a config
 * file of our own that OPENCODE_CONFIG layers over the person's files, which are never written.
 */

export const MEXERICA_AI_PROVIDER_ID = 'mexerica-ai'
export const MEXERICA_AI_PROVIDER_NAME = 'IA do Mexerica'
export const MEXERICA_AI_KEY_ENV = 'MEXERICA_AI_KEY'
/** The turn's credentials folder, which OpenAB gives each agent it starts and rewrites every turn. */
export const MEXERICA_AI_TURN_HEADER = 'x-mexerica-turn'

const MODEL_ID = /^[\w.:@-]{1,100}$/u
const CAPABILITIES_TIMEOUT_MS = 10_000

/** The account a request goes out as, as the app's request context gives it. */
export type MexericaAiAccount = { api: string; token: string | null; userId: string | null }

export type MexericaAiOffer = { baseURL: string; models: string[] }

/** The route names the server offers this account; none when it offers nothing or cannot say. */
export async function offeredModels(
  account: MexericaAiAccount,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  if (!account.token) return []
  try {
    const res = await fetchImpl(`${account.api}/mexerica-ai/capabilities`, {
      headers: { Authorization: `Bearer ${account.token}` },
      signal: AbortSignal.timeout(CAPABILITIES_TIMEOUT_MS),
    })

    if (!res.ok) return []
    const body = (await res.json()) as { mexericaAi?: { version?: unknown; models?: unknown } }
    const models = body.mexericaAi?.version === 1 ? body.mexericaAi.models : undefined

    return Array.isArray(models)
      ? [...new Set(models.filter((m): m is string => typeof m === 'string' && MODEL_ID.test(m)))]
      : []
  } catch {
    return []
  }
}

/** Our own OpenCode config: only the IA do Mexerica provider, for OPENCODE_CONFIG. */
export function mexericaAiOpenCodeConfig(offer: MexericaAiOffer) {
  return {
    $schema: 'https://opencode.ai/config.json',
    provider: {
      [MEXERICA_AI_PROVIDER_ID]: {
        npm: '@ai-sdk/openai-compatible',
        name: MEXERICA_AI_PROVIDER_NAME,
        options: {
          baseURL: offer.baseURL,
          apiKey: `{env:${MEXERICA_AI_KEY_ENV}}`,
          headers: { [MEXERICA_AI_TURN_HEADER]: '{env:OPENAB_CREDENTIALS_DIR}' },
        },
        models: Object.fromEntries(offer.models.map((id) => [id, { name: id }])),
      },
    },
  }
}

export const mexericaAiConfigFile = (agentHome: string) =>
  path.join(agentHome, '.mexerica', 'ia-do-mexerica', 'opencode.json')

/** Whether the person's own OpenCode config already names our provider: then it stays theirs. */
export function personalEntry(agentHome: string): boolean {
  return ['opencode.json', 'opencode.jsonc'].some((name) => {
    try {
      return readFileSync(path.join(agentHome, '.config', 'opencode', name), 'utf8').includes(
        `"${MEXERICA_AI_PROVIDER_ID}"`,
      )
    } catch {
      return false
    }
  })
}

export type ProbeExtra = { env: Record<string, string>; models: string[] }

/** What a model probe adds: every provider's variables, and our models beside a custom list. */
export function probeExtras(custom: ProbeExtra | undefined, ours: ProbeExtra | undefined) {
  return {
    secretEnv: { ...custom?.env, ...ours?.env },
    ...(custom ? { models: [...custom.models, ...(ours?.models ?? [])] } : {}),
  }
}
