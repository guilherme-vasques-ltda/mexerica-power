import { HTTPException } from 'hono/http-exception'
import { matchedRoutes } from 'hono/route'

import { conversationTeamApiPathAllowed } from '@/routes/teams/conversation-api-routes'

import type { Context, MiddlewareHandler } from 'hono'
import type { ReadableStreamDefaultReader } from 'node:stream/web'

const MiB = 1024 * 1024
const grafanaProxyRoute = '/teams/:teamId/grafana-instances/:instanceId/proxy/*'
const onError = (c: Context) =>
  c.json({ error: { code: 'payload_too_large', message: 'Request body is too large' } }, 413)

async function deferBodyLimit(
  c: Context,
  next: () => Promise<void>,
  body: ReadableStream<Uint8Array>,
  maxSize: number,
): Promise<void> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let size = 0
  const state = { exceeded: false }
  const request = c.req.raw
  const stream = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        reader ??= body.getReader()
        const { done, value } = await reader.read()

        if (done) {
          controller.close()

          return
        }

        size += value.byteLength
        if (size > maxSize) {
          state.exceeded = true
          controller.error(new HTTPException(413, { message: 'Request body is too large' }))
          await reader.cancel()

          return
        }
        controller.enqueue(value)
      },
      cancel: (reason: unknown) => (reader ? reader.cancel(reason) : body.cancel(reason)),
    },
    { highWaterMark: 0 },
  )

  c.req.raw = new Request(request, { body: stream })
  await next()
  if (state.exceeded) c.res = onError(c)
}

const exceptions: { method: string; path: RegExp; maxMiB?: number }[] = [
  {
    method: 'POST',
    path: /^\/teams\/[^/]+\/official-mcp\/titanos\/connections\/[a-f0-9]{24}\/bots\/[^/]+\/media\/[a-f0-9-]{36}\/(?:prepare|[a-f0-9-]{36})$/,
    maxMiB: 5,
  },
  { method: 'POST', path: /^\/agent\/(?:review\/)?chat$/, maxMiB: 40 },
  { method: 'POST', path: /^\/mexerica-ai\/v1\/chat\/completions$/, maxMiB: 16 },
  {
    method: 'POST',
    path: /^\/teams\/[^/]+\/cloudflare-accounts\/[^/]+\/r2\/buckets\/[^/]+\/objects$/,
    maxMiB: 21,
  },
  {
    method: 'POST',
    path: /^\/teams\/[^/]+\/cloudflare-accounts\/[^/]+\/d1\/databases\/[^/]+\/query$/,
    maxMiB: 2,
  },
  {
    method: 'PUT',
    path: /^\/teams\/[^/]+\/cloudflare-accounts\/[^/]+\/kv\/namespaces\/[^/]+\/values$/,
    maxMiB: 32,
  },
  { method: 'POST', path: /^\/teams\/[^/]+\/dashboards\/[^/]+\/panels$/, maxMiB: 3 },
  { method: 'PUT', path: /^\/teams\/[^/]+\/dashboards\/[^/]+\/panels\/[^/]+$/, maxMiB: 3 },
  {
    method: 'POST',
    path: /^\/teams\/[^/]+\/database-connections\/[^/]+\/changes$/,
    maxMiB: 16,
  },
  {
    method: 'PATCH',
    path: /^\/teams\/[^/]+\/database-connections\/[^/]+\/changes\/[^/]+$/,
    maxMiB: 16,
  },
  { method: 'POST', path: /^\/github-app\/webhook$/, maxMiB: 25 },
  { method: 'POST', path: /^\/teams\/[^/]+\/designs(?:\/[^/]+\/ops)?$/ },
  { method: 'PUT', path: /^\/teams\/[^/]+\/designs\/[^/]+$/ },
  { method: 'POST', path: /^\/teams\/[^/]+\/boards$/ },
  { method: 'PATCH', path: /^\/teams\/[^/]+\/boards\/[^/]+$/ },
  { method: 'POST', path: /^\/agent\/bot-imports\/preview$/ },
  { method: 'POST', path: /^\/agent\/mexerica-bot-packages\/bots\/[^/]+\/update$/ },
  { method: 'POST', path: /^\/teams\/migration\/(?:preview|import)$/ },
  { method: 'POST', path: /^\/admin\/skills\/object$/ },
  { method: 'POST', path: /^\/teams\/[^/]+\/(?:skills\/object|voice-transcriptions)$/ },
  { method: 'POST', path: /^\/mexerica-voice\/transcription$/ },
  { method: 'POST', path: /^\/desktop\/crash-reports$/ },
  { method: 'PUT', path: /^\/agent\/conversations\/[^/]+\/avatar\/image$/ },
  { method: 'PUT', path: /^\/auth\/(?:agent-profile|cli-tokens\/[^/]+|me)\/avatar$/ },
  { method: 'PUT', path: /^\/teams\/[^/]+\/avatar$/ },
  // Per-bot storage checks the exact declared size of each file itself.
  { method: 'PUT', path: /^\/mexerica-storage\/objects\/[^/]+$/ },
  // A sealed typed-Vault file: 10 MiB with its nonce and tag (vault-entries/files.ts).
  { method: 'PUT', path: /^\/mexerica-vault\/files\/[^/]+$/, maxMiB: 11 },
  // A report sent from its card carries up to 1 MB of screenshots in base64 (support-tickets).
  { method: 'POST', path: /^\/agent\/mexerica-support\/reports\/[^/]+\/send$/, maxMiB: 2 },
  // A request to fal.ai carries its pictures in base64 (images/relay-routes.ts).
  { method: 'POST', path: /^\/mexerica-fal\/queue\/.+$/, maxMiB: 32 },
  // Chrome extension tool call results can carry a base64 JPEG viewport capture (routes.ts).
  {
    method: 'POST',
    path: /^\/mexerica-chrome\/links\/[^/]+\/results\/[^/]+$/,
    maxMiB: 5,
  },
]

function matchesConversationDispatch(method: string, path: string): boolean {
  const suffix = /^\/teams\/[^/]+(\/.*)$/su.exec(path)?.[1]

  return suffix !== undefined && conversationTeamApiPathAllowed(method, suffix)
}

export const limitRequestBody: MiddlewareHandler = async (c, next) => {
  const { body, headers } = c.req.raw

  if (!body) return next()

  const routes = matchedRoutes(c)
  const isGrafanaProxy = routes.some(
    (route) => route.method === 'ALL' && route.path === grafanaProxyRoute,
  )

  if (
    !isGrafanaProxy &&
    !routes.some((route) => route.method === c.req.method) &&
    !matchesConversationDispatch(c.req.method, c.req.path)
  )
    return next()

  const rule = exceptions.find(
    (entry) => entry.method === c.req.method && entry.path.test(c.req.path),
  )

  if (rule && rule.maxMiB === undefined) return next()

  const maxSize = (isGrafanaProxy ? 2 : (rule?.maxMiB ?? 1)) * MiB
  const declared = headers.get('content-length')

  if (declared !== null && /^\d+$/.test(declared) && !headers.has('transfer-encoding')) {
    return Number(declared) > maxSize ? onError(c) : next()
  }

  return deferBodyLimit(c, next, body, maxSize)
}
