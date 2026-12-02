import { bodyLimit } from 'hono/body-limit'

import type { Context, MiddlewareHandler } from 'hono'

const MiB = 1024 * 1024
const onError = (c: Context) =>
  c.json({ error: { code: 'payload_too_large', message: 'Request body is too large' } }, 413)
const defaultLimit = bodyLimit({ maxSize: MiB, onError })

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

const rules = exceptions.map(({ method, path, maxMiB }) => ({
  method,
  path,
  limit: maxMiB === undefined ? null : bodyLimit({ maxSize: maxMiB * MiB, onError }),
}))

export const limitRequestBody: MiddlewareHandler = (c, next) => {
  if (!c.req.raw.body) return next()

  const path = c.req.path.replace(/\/$/, '')
  const rule = rules.find((entry) => entry.method === c.req.method && entry.path.test(path))

  if (!rule) return defaultLimit(c, next)

  return rule.limit ? rule.limit(c, next) : next()
}
