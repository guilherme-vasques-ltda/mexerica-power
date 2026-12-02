import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { matchedRoutes } from 'hono/route'

import type { Context, MiddlewareHandler } from 'hono'
import type { ReadableStreamDefaultReader } from 'node:stream/web'

const MiB = 1024 * 1024
const onError = (c: Context) =>
  c.json({ error: { code: 'payload_too_large', message: 'Request body is too large' } }, 413)
const defaultLimit = bodyLimit({ maxSize: MiB, onError })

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
  const declared = request.headers.has('transfer-encoding')
    ? 0
    : Number(request.headers.get('content-length'))
  const stream = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (declared > maxSize) {
          state.exceeded = true
          controller.error(new HTTPException(413, { message: 'Request body is too large' }))
          await body.cancel()

          return
        }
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
  { method: 'POST', path: /^\/agent\/chat$/, maxMiB: 40 },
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
  { method: 'POST', path: /^\/gitlab-app\/webhook$/, maxMiB: 1 },
  { method: 'POST', path: /^\/teams\/[^/]+\/designs(?:\/[^/]+\/ops)?$/ },
  { method: 'PUT', path: /^\/teams\/[^/]+\/designs\/[^/]+$/ },
  { method: 'POST', path: /^\/teams\/[^/]+\/boards$/ },
  { method: 'PATCH', path: /^\/teams\/[^/]+\/boards\/[^/]+$/ },
  { method: 'POST', path: /^\/agent\/bot-imports\/preview$/ },
  { method: 'POST', path: /^\/teams\/migration\/(?:preview|import)$/ },
  { method: 'POST', path: /^\/admin\/skills\/object$/ },
  { method: 'POST', path: /^\/teams\/[^/]+\/(?:skills\/object|voice-transcriptions)$/ },
  { method: 'POST', path: /^\/desktop\/crash-reports$/ },
  { method: 'PUT', path: /^\/agent\/conversations\/[^/]+\/avatar\/image$/ },
  { method: 'PUT', path: /^\/auth\/(?:agent-profile|cli-tokens\/[^/]+|me)\/avatar$/ },
  { method: 'PUT', path: /^\/teams\/[^/]+\/avatar$/ },
]

export const limitRequestBody: MiddlewareHandler = (c, next) => {
  const { body } = c.req.raw

  if (!body || !matchedRoutes(c).some((route) => route.method === c.req.method)) return next()

  const rule = exceptions.find(
    (entry) => entry.method === c.req.method && entry.path.test(c.req.path),
  )

  if (!rule) return defaultLimit(c, next)

  return rule.maxMiB === undefined ? next() : deferBodyLimit(c, next, body, rule.maxMiB * MiB)
}
