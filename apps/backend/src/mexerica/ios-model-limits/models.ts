// Which models the iPhone and iPad may use. The App Store counts what an app can show, so there a
// model advertised as unrestricted stays out, and so does one this server cannot name. No other app
// is limited.
import { z } from 'zod'

import { OPENROUTER_URL, readJson } from '../model-catalog/sources'

export type ModelVerdict = 'allowed' | 'unrestricted' | 'unknown'

/** True for each listed model its maker or OpenRouter advertises as unrestricted. */
export type OpenRouterList = ReadonlyMap<string, boolean>

/** "Other compatible AI" (connect-ai-login.mjs): its address may call any model by any name. */
export const OTHER_AI_CARD = 'mexerica-card:other'
const OTHER_AI = 'mexerica-other-'
const OPENROUTER = 'openrouter/'
const ADVERTISED = /uncensor|unfilter|abliterat|\bnsfw\b|without (?:refusals|censorship|filters)/iu
/** By its own name, a model or a provider of any other service. */
const NAMED = new RegExp(`${ADVERTISED.source}|unrestricted`, 'iu')
const FRESH_MS = 24 * 60 * 60 * 1000
const RETRY_MS = 60 * 1000
/** A message waits this long, at most, for a list never read. */
const FIRST_READ_MS = 3 * 1000

const listShape = z.object({
  data: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().nullish().catch(undefined),
        description: z.string().nullish().catch(undefined),
      }),
    )
    .min(1),
})

/** A model without its variant, such as `:free`. */
const plain = (id: string) => id.split(':')[0]!

export function parseOpenRouterList(raw: unknown): OpenRouterList {
  return new Map(
    listShape
      .parse(raw)
      .data.map(({ id, name, description }) => [
        plain(id).toLowerCase(),
        ADVERTISED.test([id, name, description].join(' ')),
      ]),
  )
}

/** Whether what a service calls a model or a provider says it is unrestricted. */
export const namedUnrestricted = (...names: (string | undefined)[]) =>
  names.some((name) => name !== undefined && NAMED.test(name))

/** Whether the answer needs OpenRouter's list; every other model is told by its name alone. */
export const needsList = (model: string) => model.trim().toLowerCase().startsWith(OPENROUTER)

/** `list` is absent while OpenRouter's list was never read: then none of its models is known. */
export function modelVerdict(model: string, list?: OpenRouterList): ModelVerdict {
  const value = model.trim().toLowerCase()

  if (value.startsWith(OTHER_AI)) return 'unknown'
  if (namedUnrestricted(value)) return 'unrestricted'
  if (!needsList(value)) return 'allowed'
  // OpenCode adds the effort after the model: `openrouter/maker/model/high`.
  const [maker, name] = value.slice(OPENROUTER.length).split('/')

  // OpenRouter's own (`openrouter/auto`, `openrouter/free`) choose the model behind the name.
  if (!maker || !name || maker === 'openrouter') return 'unknown'
  const advertised = list?.get(`${maker}/${plain(name)}`)

  if (advertised === undefined) return 'unknown'

  return advertised ? 'unrestricted' : 'allowed'
}

/** OpenRouter's public list, read at most once a day; the last good one answers meanwhile. */
export function openRouterList(
  read = async () => parseOpenRouterList(await readJson(OPENROUTER_URL, fetch)),
  now = Date.now,
  firstReadMs = FIRST_READ_MS,
) {
  let list: OpenRouterList | undefined
  let next = 0
  let reading: Promise<void> | undefined

  return async () => {
    if (now() >= next)
      reading ??= read()
        .then((fresh) => {
          list = fresh
          next = now() + FRESH_MS
        })
        .catch(() => {
          next = now() + RETRY_MS
        })
        .finally(() => {
          reading = undefined
        })
    // Only a server with no list yet waits for it, and not for long.
    if (!list) await Promise.race([reading, Bun.sleep(firstReadMs)])

    return list
  }
}
