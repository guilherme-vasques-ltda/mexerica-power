import { z } from 'zod'

import { readStreamWithLimit } from '../websearch/stream-limit'

import { normalizeModel } from './catalog'
import { perMillion, priceOf, risesWithPrompt } from './prices'

import type { ModelFacts, SourceReading } from './catalog'
import type { ModelPrice } from './prices'

/** Two public lists, read without a key and without sending anything. */
export const MODELS_DEV_URL = 'https://models.dev/api.json'
export const OPENROUTER_URL = 'https://openrouter.ai/api/v1/models'

const MODELS_DEV_PROVIDERS = ['anthropic', 'openai', 'google'] as const

/** Makers read from models.dev for their own prices alone, by the name OpenRouter gives them. */
const PRICED_MAKERS = {
  xai: 'x-ai',
  zai: 'z-ai',
  deepseek: 'deepseek',
  moonshotai: 'moonshotai',
  minimax: 'minimax',
  mistral: 'mistralai',
} as const

/** OpenRouter lists hundreds of models; only these makers' are kept. */
export const OPENROUTER_AUTHORS: ReadonlySet<string> = new Set([
  'anthropic',
  'openai',
  'google',
  'x-ai',
  'deepseek',
  'qwen',
  'mistralai',
  'moonshotai',
  'z-ai',
  'minimax',
  'meta',
  'meta-llama',
  'nvidia',
])
const MAX_BYTES = 32 * 1024 * 1024
const MAX_MODELS = 2000
const TIMEOUT_MS = 60_000
const TRIES = 3
const RETRY_DELAY_MS = 5_000

type Fetch = (url: string, init: RequestInit) => Promise<Response>

// Only a model's id has to read. Anything else that does not is left out, so a field that changed
// never makes a listed model look gone.
const amount = z.number().finite().nonnegative().optional().catch(undefined)
const count = z.number().int().positive().optional().catch(undefined)
const words = z.string().trim().min(1).max(200).optional().catch(undefined)
const modalities = z.array(z.string()).optional().catch(undefined)
const list = z.array(z.unknown()).optional().catch(undefined)

const modelsDevModel = z.object({
  name: words,
  status: words,
  release_date: words,
  limit: z.object({ context: count }).optional().catch(undefined),
  cost: z
    .object({
      input: amount,
      output: amount,
      cache_read: amount,
      cache_write: amount,
      tiers: list,
    })
    .optional()
    .catch(undefined),
  modalities: z.object({ input: modalities, output: modalities }).optional().catch(undefined),
})
const modelsDevProvider = z.object({ models: z.record(z.string(), z.unknown()) })
const modelsDevShape = z.object({
  anthropic: modelsDevProvider,
  openai: modelsDevProvider,
  google: modelsDevProvider,
})

const openRouterShape = z.object({ data: z.array(z.unknown()) })
const openRouterId = z.object({ id: z.string() })
const openRouterModel = z.object({
  name: words,
  created: count,
  context_length: count,
  architecture: z
    .object({ input_modalities: modalities, output_modalities: modalities })
    .optional()
    .catch(undefined),
  pricing: z
    .object({
      prompt: words,
      completion: words,
      input_cache_read: words,
      input_cache_write: words,
      request: words,
      overrides: list,
    })
    .optional()
    .catch(undefined),
})

const isChat = (model: string, output: string[] | undefined) =>
  !/(?:^|-)embedding(?:-|$)/u.test(model) && (!output || output.includes('text'))

const imageInput = (inputs: string[] | undefined) =>
  inputs?.length ? inputs.includes('image') : undefined

function dateOf(value: string | number | undefined) {
  if (value === undefined) return
  const date = new Date(typeof value === 'number' ? value * 1000 : value)

  return Number.isNaN(date.getTime()) ? undefined : date
}

const makerPrice = (cost: z.infer<typeof modelsDevModel>['cost']) =>
  priceOf(
    cost?.input,
    cost?.output,
    cost?.cache_read,
    cost?.cache_write,
    Boolean(cost?.tiers?.length),
  )

/** One entry per model: the plain name's facts win over a dated or `:batch` variant's. */
function onePerModel(rows: { raw: string; facts: ModelFacts }[]) {
  const models = new Map<string, ModelFacts>()

  for (const { facts } of rows.toSorted((a, b) => a.raw.length - b.raw.length))
    if (!models.has(facts.id)) models.set(facts.id, facts)

  return [...models.values()]
}

function checked(source: string, models: ModelFacts[]): SourceReading {
  if (models.length === 0) throw new Error(`The ${source} catalog came back empty`)
  if (models.length > MAX_MODELS)
    throw new Error(`The ${source} catalog has more models than expected`)

  return { source, models }
}

export function parseModelsDev(raw: unknown): SourceReading {
  const catalog = modelsDevShape.parse(raw)
  const models = MODELS_DEV_PROVIDERS.flatMap((provider) => {
    const rows = Object.entries(catalog[provider].models).flatMap(([key, value]) => {
      const parsed = modelsDevModel.safeParse(value)
      const model = parsed.success ? parsed.data : undefined
      const name = normalizeModel(key)

      if (!name || !isChat(name, model?.modalities?.output)) return []

      return [
        {
          raw: key,
          facts: {
            id: `${provider}/${name}`,
            provider,
            name: model?.name ?? key,
            contextWindow: model?.limit?.context,
            imageInput: imageInput(model?.modalities?.input),
            price: makerPrice(model?.cost),
            releasedAt: dateOf(model?.release_date),
            ...(model?.status === 'deprecated' ? { deprecated: true } : {}),
          },
        },
      ]
    })

    if (rows.length === 0) throw new Error(`models.dev listed no ${provider} models`)

    return onePerModel(rows)
  })

  return { ...checked('models.dev', models), makerPrices: makerPrices(raw) }
}

/** A maker that does not read has no price here; it never fails the reading. */
function makerPrices(raw: unknown) {
  const prices = new Map<string, ModelPrice>()

  for (const [key, maker] of Object.entries(PRICED_MAKERS)) {
    const provider = modelsDevProvider.safeParse((raw as Record<string, unknown>)[key])

    const models = Object.entries(provider.data?.models ?? {})

    // The plain name first: a dated one's price never takes its place.
    for (const [name, value] of models.toSorted(([a], [b]) => a.length - b.length)) {
      const price = makerPrice(modelsDevModel.safeParse(value).data?.cost)
      const id = `${maker}/${normalizeModel(name)}`

      if (price && !prices.has(id)) prices.set(id, price)
    }
  }

  return prices
}

export function parseOpenRouter(raw: unknown): SourceReading {
  const rows = openRouterShape.parse(raw).data.flatMap((value) => {
    const id = openRouterId.safeParse(value)

    if (!id.success) return []
    const [provider, model, ...rest] = id.data.id.split('/')

    if (!provider || !model || rest.length > 0 || !OPENROUTER_AUTHORS.has(provider)) return []
    const parsed = openRouterModel.safeParse(value)
    const facts = parsed.success ? parsed.data : undefined
    const name = normalizeModel(model)

    if (!name || !isChat(name, facts?.architecture?.output_modalities)) return []
    // A variant's price is its own, not the model's.
    const pricing = model.includes(':') ? undefined : facts?.pricing
    // Charged by the request: its token rates alone, often zero, would mislead.
    const perRequest = Number(pricing?.request) > 0
    const variablePrice = [pricing?.prompt, pricing?.completion].some((rate) => Number(rate) === -1)

    return [
      {
        raw: id.data.id,
        facts: {
          id: `${provider}/${name}`,
          provider,
          name:
            facts?.name
              ?.replace(/^[^:]+:/u, '')
              .replace(/\([a-z]+\)$/u, '')
              .trim() || model,
          contextWindow: facts?.context_length,
          imageInput: model.includes(':')
            ? undefined
            : imageInput(facts?.architecture?.input_modalities),
          ...(variablePrice && { variablePrice: true as const }),
          price: perRequest
            ? undefined
            : priceOf(
                perMillion(pricing?.prompt),
                perMillion(pricing?.completion),
                perMillion(pricing?.input_cache_read),
                perMillion(pricing?.input_cache_write),
                risesWithPrompt(pricing?.overrides),
              ),
          releasedAt: dateOf(facts?.created),
        },
      },
    ]
  })

  return checked('openrouter', onePerModel(rows))
}

export async function readJson(url: string, fetcher: Fetch) {
  const response = await fetcher(url, {
    headers: { accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })

  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`${new URL(url).host} answered ${String(response.status)}`)
  }
  const body = await readStreamWithLimit(response, MAX_BYTES, 'abort')

  if (!body.ok) throw new Error(`${new URL(url).host} answered more than expected`)

  return JSON.parse(body.text) as unknown
}

/** Every source, whole. One that fails or reads wrong fails the reading, so nothing looks missing. */
export async function readModelSources(
  fetcher: Fetch = fetch,
  wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
): Promise<SourceReading[]> {
  const read = async (url: string, parse: (raw: unknown) => SourceReading) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return parse(await readJson(url, fetcher))
      } catch (error) {
        if (attempt >= TRIES) throw error
        await wait(RETRY_DELAY_MS * attempt)
      }
    }
  }

  return Promise.all([read(MODELS_DEV_URL, parseModelsDev), read(OPENROUTER_URL, parseOpenRouter)])
}
