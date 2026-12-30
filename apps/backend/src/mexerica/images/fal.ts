// The one image service a person may connect with their own key, fal.ai, and its one model: what is
// asked, what it may cost, how each answer reads and the only hosts ever reached (MEP-1599).
import { createHash } from 'node:crypto'

import { z } from 'zod'

export const IMAGE_MODEL = 'fal-ai/flux/schnell'
export const IMAGE_MODEL_NAME = 'FLUX.1 [schnell]'

export const IMAGE_SIZES = {
  square: { width: 1024, height: 1024 },
  landscape: { width: 1024, height: 768 },
  portrait: { width: 768, height: 1024 },
} as const
export type ImageSize = keyof typeof IMAGE_SIZES
export const IMAGE_SIZE_NAMES = Object.keys(IMAGE_SIZES) as [ImageSize, ...ImageSize[]]

/** fal.ai's list price, in millionths of a dollar. */
const MICROS_PER_MEGAPIXEL = 3000
/** fal.ai rounds up to the megapixel without saying which one: the smaller gives the higher cost. */
const MEGAPIXEL = 1_000_000

/** The size in pixels and the most it costs at the list price. */
export function imageQuote(size: ImageSize) {
  const { width, height } = IMAGE_SIZES[size]

  return {
    width,
    height,
    maxCostMicros: Math.ceil((width * height) / MEGAPIXEL) * MICROS_PER_MEGAPIXEL,
  }
}

export type ImageTerms = {
  prompt: string
  size: ImageSize
  width: number
  height: number
  maxCostMicros: number
  botId: string
  teamId: string
  ownerUserId: string
}

/** What a confirmation is tied to: any change in it needs a new card. */
export const termsDigest = (terms: ImageTerms) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        IMAGE_MODEL,
        terms.prompt,
        terms.size,
        terms.width,
        terms.height,
        terms.maxCostMicros,
        terms.botId,
        terms.teamId,
        terms.ownerUserId,
      ]),
    )
    .digest('hex')

export type FalRequest = {
  url: string
  method: 'GET' | 'POST' | 'PUT'
  headers: Record<string, string>
  body?: string
  maxBytes: number
  timeoutMs: number
}

/** A picture of these sizes is far smaller. */
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024
const ANSWER_MAX_BYTES = 256 * 1024

export const SEND_TIMEOUT_MS = 20_000
const READ_TIMEOUT_MS = 15_000
const DOWNLOAD_TIMEOUT_MS = 60_000
/** A script's request may carry several pictures. */
const RELAY_TIMEOUT_MS = 90_000
const MIB = 1024 * 1024

const QUEUE = 'https://queue.fal.run'
/** Only a file here follows the restricted access asked for, and takes the owner's file token. */
const RESTRICTED_FILES = 'v3b.fal.media'
/** Every host fal.ai documents for a result's file. */
const FILE_HOSTS: ReadonlySet<string> = new Set([RESTRICTED_FILES, 'v3.fal.media', 'fal.media'])

export const FAL_HOSTS: ReadonlySet<string> = new Set([
  'queue.fal.run',
  'rest.fal.ai',
  'api.fal.ai',
  ...FILE_HOSTS,
])

const REQUEST_ID = /^[A-Za-z0-9-]{8,100}$/u
/** A model's id as fal.ai names it, `owner/app` and up to four more parts, with nothing to escape. */
const ENDPOINT = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*){1,5}$/iu

export const isFalEndpoint = (text: string) =>
  text.length <= 200 &&
  ENDPOINT.test(text) &&
  !text.split('/').includes('requests') &&
  // Their queue answers under three parts: one would be charged and its result never found.
  !/^(?:workflows|comfy)\//iu.test(text)
/** The queue answers about a request under the first two parts of its model's id. */
export const falApp = (endpoint: string) => endpoint.split('/').slice(0, 2).join('/')

const withKey = (key: string) => ({ Accept: 'application/json', Authorization: `Key ${key}` })
const read = { maxBytes: ANSWER_MAX_BYTES, timeoutMs: READ_TIMEOUT_MS }
/** Built here from the id alone: an address in an answer is never followed. */
const requestUrl = (id: string, end = '', app = 'fal-ai/flux') =>
  `${QUEUE}/${app}/requests/${id}${end}`

export const falSubmit = (
  key: string,
  { prompt, width, height }: Pick<ImageTerms, 'prompt' | 'width' | 'height'>,
): FalRequest => ({
  url: `${QUEUE}/${IMAGE_MODEL}`,
  method: 'POST',
  headers: {
    ...withKey(key),
    'Content-Type': 'application/json',
    'X-Fal-Store-IO': '0',
    'X-Fal-No-Retry': '1',
    'X-Fal-Object-Lifecycle-Preference': JSON.stringify({
      expiration_duration_seconds: 3600,
      initial_acl: { default: 'hide' },
    }),
  },
  body: JSON.stringify({
    prompt,
    image_size: { width, height },
    num_images: 1,
    enable_safety_checker: true,
    output_format: 'jpeg',
    sync_mode: false,
  }),
  maxBytes: ANSWER_MAX_BYTES,
  timeoutMs: SEND_TIMEOUT_MS,
})

export const falStatus = (key: string, id: string): FalRequest => ({
  url: requestUrl(id, '/status'),
  method: 'GET',
  headers: withKey(key),
  ...read,
})

export const falResult = (key: string, id: string): FalRequest => ({
  url: requestUrl(id),
  method: 'GET',
  headers: withKey(key),
  ...read,
})

export const falCancel = (key: string, id: string): FalRequest => ({
  url: requestUrl(id, '/cancel'),
  method: 'PUT',
  headers: withKey(key),
  ...read,
})

/** A request a Bot's own script wrote, sent as it is. */
export const falRelaySubmit = (key: string, endpoint: string, body: string): FalRequest => ({
  url: `${QUEUE}/${endpoint}`,
  method: 'POST',
  headers: {
    ...withKey(key),
    'Content-Type': 'application/json',
    'X-Fal-No-Retry': '1',
    'X-Fal-Request-Start-Timeout': '600',
  },
  body,
  maxBytes: ANSWER_MAX_BYTES,
  timeoutMs: RELAY_TIMEOUT_MS,
})

const FOLLOW = {
  status: ['GET', '/status'],
  result: ['GET', ''],
  cancel: ['PUT', '/cancel'],
} as const

export type FalFollow = keyof typeof FOLLOW

export function falRelayFollow(key: string, app: string, id: string, what: FalFollow): FalRequest {
  const [method, end] = FOLLOW[what]

  return { url: requestUrl(id, end, app), method, headers: withKey(key), ...read, maxBytes: MIB }
}

/** What fal.ai's own queue answers a new request with. */
export const falTicket = (app: string, id: string) => ({
  request_id: id,
  response_url: requestUrl(id, '', app),
  status_url: requestUrl(id, '/status', app),
  cancel_url: requestUrl(id, '/cancel', app),
})

/** The short token a restricted file is read with. It costs nothing, so it also proves a key. */
export const falFileToken = (key: string): FalRequest => ({
  url: 'https://rest.fal.ai/storage/auth/token?storage_type=fal-cdn-v3',
  method: 'POST',
  headers: { ...withKey(key), 'Content-Type': 'application/json' },
  body: JSON.stringify({ expiration_seconds: 300 }),
  ...read,
})

export const falDownload = (url: string, token: string | null): FalRequest => ({
  url,
  method: 'GET',
  headers: {
    Accept: 'image/jpeg,image/png',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  },
  maxBytes: IMAGE_MAX_BYTES,
  timeoutMs: DOWNLOAD_TIMEOUT_MS,
})

/** Whether an address is https on one of `hosts`, on its own port, with nothing signed into it. */
export function onHost(raw: string, hosts: ReadonlySet<string>): boolean {
  if (!URL.canParse(raw)) return false
  const url = new URL(raw)

  return (
    url.protocol === 'https:' &&
    !url.port &&
    !url.username &&
    !url.password &&
    hosts.has(url.hostname)
  )
}

export const needsFileToken = (url: string) => new URL(url).hostname === RESTRICTED_FILES

function parsed<T>(schema: z.ZodType<T>, bytes: Uint8Array): T | null {
  try {
    return schema.safeParse(JSON.parse(new TextDecoder().decode(bytes))).data ?? null
  } catch {
    return null
  }
}

const submitted = z.object({ request_id: z.string().regex(REQUEST_ID) })
const status = z.object({
  status: z.enum(['IN_QUEUE', 'IN_PROGRESS', 'COMPLETED']),
  error: z.unknown().optional(),
  error_type: z.unknown().optional(),
})
const fileToken = z.object({ token: z.string().regex(/^[\x21-\x7e]{1,8192}$/u) })
const result = z.object({
  images: z.tuple([z.object({ url: z.string().max(2048) })]),
  has_nsfw_concepts: z.tuple([z.boolean()]),
})

export const readRequestId = (bytes: Uint8Array) => parsed(submitted, bytes)?.request_id ?? null
export const readFileToken = (bytes: Uint8Array) => parsed(fileToken, bytes)?.token ?? null

export function readStatus(bytes: Uint8Array): 'running' | 'done' | 'failed' | null {
  const answer = parsed(status, bytes)

  if (!answer) return null
  if (answer.status !== 'COMPLETED') return 'running'

  return answer.error || answer.error_type ? 'failed' : 'done'
}

/** The one image's address, on a host of fal.ai's; or why there is none to take. */
export function readResult(
  bytes: Uint8Array,
): { url: string } | { problem: 'blocked' | 'bad_file' } {
  const answer = parsed(result, bytes)

  if (!answer) return { problem: 'bad_file' }
  if (answer.has_nsfw_concepts[0]) return { problem: 'blocked' }
  const url = answer.images[0].url

  return onHost(url, FILE_HOSTS) ? { url } : { problem: 'bad_file' }
}
