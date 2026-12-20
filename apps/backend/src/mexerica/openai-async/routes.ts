import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { sealers } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { redisEnabled } from '@/lib/redis'
import { currentEntry } from '@/mexerica/official-mcp/membership'
import { parseWebhookPayload, readRawWebhookBody } from '@/mexerica/webhook-inbound/raw-body'

import { capabilitiesV1, idSchema, submission } from './contract'
import { find, listNotices, markSeen, openField, requestAction, submit } from './store'
import { receiveWebhook } from './webhook'

import type { Job, Scope } from './store'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context, MiddlewareHandler } from 'hono'

type Vars = AuthVariables & { taskScope: Scope }
const notFound = () => new AppError(404, 'not_found', 'Not found')
const base = '/teams/:teamId'

function jobId(c: Context<{ Variables: Vars }>) {
  const id = idSchema.safeParse(c.req.param('id'))

  if (!id.success) throw notFound()

  return id.data
}

function view(job: Job) {
  if (job.deleteRequested || job.expiresAt <= new Date()) throw notFound()
  const active = job.phase === 'queued' ? 'queued' : 'running'

  return {
    id: job.id,
    kind: job.kind,
    status: job.outcome ?? (job.cancelRequested ? 'cancelling' : active),
    costUpperBoundMicros: job.costUpperBoundMicros,
    expiresAt: job.expiresAt.toISOString(),
  }
}

export const openAIAsyncAvailable = () =>
  config.mexericaOpenAIAsync.enabled && redisEnabled() && sealers.linode.available()

export const routeDeps = {
  enabled: openAIAsyncAvailable,
  hooked: () => config.mexericaOpenAIAsync.webhookSecret,
  member: currentEntry,
  submit,
  find,
  listNotices,
  markSeen,
  requestAction,
  open: (job: Job) => openField(job, 'output'),
  webhook: receiveWebhook,
}

export function createOpenAIAsyncRoutes(
  auth: MiddlewareHandler<{ Variables: AuthVariables }>,
  deps = routeDeps,
) {
  const app = new Hono<{ Variables: Vars }>()

  app.post('/webhook', (c) => {
    const secret = deps.hooked()

    if (!secret || !/^whsec_[a-z0-9+/]{16,256}={0,2}$/iu.test(secret)) throw notFound()

    return deps.webhook(c, secret)
  })
  app.use('*', auth)
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun'))
      throw new AppError(403, 'session_required', 'Sign in again to continue')
    await next()
  })
  app.get('/capabilities', (c) => c.json(deps.enabled() ? { openAIAsync: capabilitiesV1 } : {}))
  app.use(`${base}/*`, async (c, next) => {
    const teamId = c.req.param('teamId').toLowerCase()
    const userId = c.get('userId')

    if (!ObjectId.isValid(teamId)) throw notFound()
    const membership = await deps.member(teamId, userId)

    if (membership === null) throw notFound()
    c.set('taskScope', { userId, teamId, membership })
    await next()
  })
  app.post(`${base}/jobs`, async (c) => {
    if (!deps.enabled()) throw notFound()
    const body = submission.safeParse(
      parseWebhookPayload(await readRawWebhookBody(c, 256 * 1024), 'application/json'),
    )

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid request')
    const scope = c.get('taskScope')
    const job = await deps.submit(scope, body.data)

    if (job.membership !== scope.membership) throw notFound()

    return c.json(view(job), 202)
  })
  app.get(`${base}/jobs/:id`, async (c) => {
    const job = await deps.find(c.get('taskScope'), jobId(c))

    if (!job) throw notFound()

    return c.json({ ...view(job), ...(job.output ? { items: deps.open(job) } : {}) })
  })
  app.post(`${base}/jobs/:id/cancel`, async (c) => {
    await deps.requestAction(c.get('taskScope'), jobId(c), 'cancel')

    return c.body(null, 202)
  })
  app.delete(`${base}/jobs/:id`, async (c) => {
    await deps.requestAction(c.get('taskScope'), jobId(c), 'delete')

    return c.body(null, 202)
  })
  app.get(`${base}/notices`, async (c) =>
    c.json({ notices: await deps.listNotices(c.get('taskScope')) }),
  )
  app.post(`${base}/notices/:id/seen`, async (c) => {
    await deps.markSeen(c.get('taskScope'), jobId(c))

    return c.body(null, 204)
  })

  return app
}
