// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One request to a custom provider, the one each CLI's API answers without running a model:
// what Save checks for Codex, and what Test connection reports.

import { compatibleHeaders } from '../mexerica/compatible-provider-bridge.ts'
import { containsProviderKey } from '../mexerica/compatible-provider-response.ts'

import type {
  CompatibleProtocol,
  CustomProviderSaved,
} from '../../../src/mexerica/compatible-provider-types.ts'

type Agent = 'claude-code' | 'codex' | 'opencode' | 'antigravity'

const trimmed = (baseUrl: string) => (baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl)

/** An Azure resource's origin; the end-to-end tests stand a loopback stub in for every one. */
export const azureOrigin = (baseUrl: string) => process.env.NUPHOS_E2E_AZURE_ORIGIN ?? baseUrl

/** The request each API answers without running a model, and its headers besides the key. */
function requestFor(
  provider: Agent,
  azure: boolean,
  key: string,
): { method: string; route: string; headers: Record<string, string> } {
  if (azure)
    return {
      method: 'GET',
      route: '/openai/models?api-version=2024-10-21',
      headers: { 'api-key': key },
    }
  if (provider === 'codex')
    return {
      method: 'POST',
      route: '/responses',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    }
  if (provider === 'opencode')
    return {
      method: 'GET',
      route: '/models',
      headers: key ? { authorization: `Bearer ${key}` } : {},
    }
  if (provider === 'antigravity')
    return { method: 'GET', route: '/v1beta/models', headers: { 'x-goog-api-key': key } }

  return {
    method: 'GET',
    route: '/v1/models',
    headers: {
      authorization: `Bearer ${key}`,
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
  }
}

/**
 * The one request each CLI's API answers without running a model: Codex's Responses API
 * refuses an empty body (400/422), the others list their models. Null when unreachable.
 */
async function probe(
  provider: Agent,
  azure: boolean,
  baseUrl: string,
  key: string,
  compatible?: CompatibleProtocol,
) {
  const { method, route, headers } = compatible
    ? { method: 'GET', route: '/models', headers: compatibleHeaders(compatible, key) }
    : requestFor(provider, azure, key)
  const started = Date.now()
  const response = await fetch(trimmed(azure ? azureOrigin(baseUrl) : baseUrl) + route, {
    method,
    headers,
    ...(compatible ? { redirect: 'manual' } : {}),
    ...(method === 'POST' ? { body: '{}' } : {}),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null)
  const status = compatible ? response?.status : `${response?.status} ${response?.statusText}`

  return (
    response && {
      response,
      ms: Date.now() - started,
      request: `${method} ${route} → ${String(status)}`.trim(),
    }
  )
}

/** One that does not serve Codex's API answers 404 or 405. */
const servesResponses = (status: number) => status !== 404 && status !== 405

/** What one request with this key told: reached in `ms`, and what failed, with the request. */
export type CustomProviderCheck =
  | { host: string; reached: false }
  | {
      host: string
      reached: true
      ms: number
      failure?: { reason: 'key' | 'api'; request: string }
      /** How many of the given model ids the provider lists; not for Codex or Azure. */
      models?: { answered: number; total: number }
      modelIds?: string[]
    }

/** What one request with this key finds at a provider already checked by parseCustomProvider. */
export async function checkWithKey(
  provider: Agent,
  {
    baseUrl,
    models,
    type,
  }: { baseUrl: string; models: string[]; type?: CustomProviderSaved['type'] },
  key: string,
): Promise<CustomProviderCheck> {
  const host = new URL(baseUrl).host
  const azure = type === 'azure'
  const responses = provider === 'codex' && !azure
  const compatible = type === 'openai-chat' || type === 'anthropic-messages' ? type : undefined
  const answer = await probe(provider, azure, baseUrl, key, compatible)

  if (!answer) return { host, reached: false }
  const { response, ms, request } = answer

  // The Gemini API turns down a key with 400 API_KEY_INVALID.
  if (
    response.status === 401 ||
    response.status === 403 ||
    (provider === 'antigravity' && response.status === 400)
  ) {
    if (compatible) void response.body?.cancel().catch(() => {})

    return { host, reached: true, ms, failure: { reason: 'key', request } }
  }
  if (responses ? !servesResponses(response.status) : !response.ok) {
    if (compatible) void response.body?.cancel().catch(() => {})

    return { host, reached: true, ms, failure: { reason: 'api', request } }
  }
  if (compatible) {
    const listed = await compatibleModels(response, key).catch(() => null)

    if (!listed) return { host, reached: true, ms, failure: { reason: 'api', request } }
    const { ids, partial } = listed

    return {
      host,
      reached: true,
      ms,
      modelIds: [...ids].slice(0, 50),
      ...(models.length && !partial
        ? {
            models: {
              answered: models.filter((id) => ids.has(id)).length,
              total: models.length,
            },
          }
        : {}),
    }
  }
  // An Azure resource lists models, not the deployments named here.
  if (responses || azure || models.length === 0) return { host, reached: true, ms }
  const listed = await response
    .json()
    .then((body) => new Set((body as { data?: { id?: unknown }[] }).data?.map(({ id }) => id)))
    .catch(() => new Set())

  return {
    host,
    reached: true,
    ms,
    models: { answered: models.filter((id) => listed.has(id)).length, total: models.length },
  }
}

// Mexerica: what a model makes, when the list says it (OpenRouter's output_modalities).
// Text is the default, so only the other kinds are kept.
function outputKinds(
  rows: { id?: unknown; architecture?: { output_modalities?: unknown } }[] | undefined,
  ids: Set<string>,
) {
  const kinds: Record<string, 'image' | 'video' | 'audio'> = {}

  for (const row of rows ?? []) {
    const made = row?.architecture?.output_modalities

    if (typeof row?.id !== 'string' || !ids.has(row.id) || !Array.isArray(made)) continue
    if (made.includes('video')) kinds[row.id] = 'video'
    else if (made.includes('image')) kinds[row.id] = 'image'
    else if (made.includes('audio') && !made.includes('text')) kinds[row.id] = 'audio'
  }

  return kinds
}

export async function compatibleModels(
  response: Response,
  key: string,
  format?: 'opencode' | 'workers' | 'google' | 'bedrock' | 'impossibl' | 'concentrate',
) {
  if (!response.body) return null
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let body = ''

  while (true) {
    const chunk = await reader.read()

    if (chunk.done) break
    const value = chunk.value as Uint8Array

    size += value.length
    if (size > (format === 'concentrate' ? 4 : 1) * 1024 * 1024) {
      await reader.cancel()

      return null
    }
    body += decoder.decode(value, { stream: true })
  }
  const {
    data,
    result,
    models: gemini,
    has_more,
    next,
    nextPageToken,
  } = JSON.parse(body + decoder.decode()) as {
    data?: {
      id?: unknown
      api?: unknown
      owned_by?: unknown
      endpoints?: unknown
      architecture?: { output_modalities?: unknown }
    }[]
    result?: { name?: unknown; task?: { name?: unknown } }[]
    models?: { name?: unknown; supportedGenerationMethods?: string[] }[]
    has_more?: unknown
    next?: unknown
    nextPageToken?: unknown
  }

  const catalog = format === 'workers' ? result : format === 'google' ? gemini : data

  if (!Array.isArray(catalog)) return null
  const ids =
    format === 'workers'
      ? result?.filter((row) => row?.task?.name === 'Text Generation').map((row) => row.name)
      : format === 'google'
        ? gemini
            ?.filter(
              (row) =>
                Array.isArray(row?.supportedGenerationMethods) &&
                row.supportedGenerationMethods.includes('generateContent'),
            )
            .map((row) =>
              typeof row.name === 'string' ? row.name.replace(/^models\//u, '') : undefined,
            )
        : data
            ?.filter((row) => {
              const api = row?.api
              const id = row?.id

              if (format === 'bedrock')
                return (
                  row?.owned_by !== 'openai' &&
                  !(typeof id === 'string' && /^(?:openai\.|gpt-)/iu.test(id))
                )
              if (format === 'impossibl')
                return (
                  Array.isArray(row?.endpoints) && row.endpoints.includes('/v1/chat/completions')
                )

              return (
                format !== 'opencode' ||
                (typeof api === 'object' && api !== null && Object.hasOwn(api, 'chat-completions'))
              )
            })
            .map((row) => row?.id)
  const models = new Set<string>()

  for (const id of ids ?? []) {
    if (
      typeof id === 'string' &&
      /^[\w.:/@[\]-]{1,200}$/u.test(id) &&
      !containsProviderKey(id, key)
    )
      models.add(id)
  }

  return {
    ids: models,
    kinds: outputKinds(format === 'workers' || format === 'google' ? undefined : data, models),
    partial: has_more === true || Boolean(next) || Boolean(nextPageToken),
  }
}
