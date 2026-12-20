import { createHmac } from 'node:crypto'

import { expect } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'

import { openAIProvider } from './provider'
import { advance } from './reconcile'
import { createOpenAIAsyncRoutes, routeDeps } from './routes'
import { change, claim, openField, sealField } from './store'
import { receiveWebhook, webhookDeps } from './webhook'

const key = ['sk', 'local', 'only', 'fixture', 'value'].join('-')
const signingBytes = Buffer.alloc(32, 7)

export const userId = new ObjectId().toHexString()
const otherId = new ObjectId().toHexString()

export const team = new ObjectId().toHexString()
export const team2 = new ObjectId().toHexString()
export const path = `/teams/${team}`
export const result = (text: string) => ({
  status: 'completed',
  output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
})
const defaultResponse = (_url: string, _init?: RequestInit): Response => Response.json({})

export function fixture() {
  const calls: string[] = []
  const notices: string[] = []
  let clock = Date.now()
  let enabled = true
  let generation = 0
  let wakeCount = 0
  let upstream = defaultResponse
  const deps: Parameters<typeof advance>[0] = {
    canRun: (job) => Promise.resolve(job.membership === generation),
    canStart: () => enabled,
    change,
    provider: (job) =>
      openAIProvider(openField(job, 'key'), ((input: string, init: RequestInit) => {
        expect(new Headers(init.headers).get('Authorization')).toBe(`Bearer ${key}`)
        expect(init.redirect).toBe('error')
        const url = new URL(input)

        expect(url.origin).toBe('https://api.openai.com')
        calls.push(`${init.method ?? 'GET'} ${url.pathname}`)

        return Promise.resolve(upstream(url.pathname, init))
      }) as typeof fetch),
    input: (job) => openField(job, 'input'),
    sealResult: (job, items) => sealField(job._id, 'output', items),
    notify: (job) => {
      notices.push(job.id)

      return Promise.resolve()
    },
    now: () => clock,
  }
  const app = new Hono()

  app.onError(errorHandler)
  app.route(
    '/',
    createOpenAIAsyncRoutes(
      async (c, next) => {
        if (!c.req.header('X-fixture-task')) c.set('sessionId', 'local')
        if (c.req.header('X-fixture-task')) c.set('agentRun', true)
        c.set('userId', c.req.header('X-fixture-other') ? otherId : userId)
        await next()
      },
      {
        ...routeDeps,
        enabled: () => enabled,
        hooked: () => `whsec_${signingBytes.toString('base64')}`,
        member: (id, owner) =>
          Promise.resolve(id === team || (id === team2 && owner === userId) ? generation : null),
        webhook: (c, secret) =>
          receiveWebhook(c, secret, {
            ...webhookDeps,
            now: () => clock,
            wake: async (id) => {
              wakeCount++
              await webhookDeps.wake(id)
            },
          }),
      },
    ),
  )

  return {
    calls,
    notices,
    request: app.request.bind(app),
    upstream: (fn: typeof upstream) => {
      upstream = fn
    },
    switchOff: () => {
      enabled = false
    },
    rejoin: () => {
      generation++
    },
    wakeCount: () => wakeCount,
    async tick(ms = 47_000) {
      clock += ms
      const job = await claim(new Date(clock))

      if (job) await advance(deps, job)

      return job
    },
    async submit(id: string, kind: 'response' | 'batch' = 'response', budget = 10_000_000) {
      return await app.request(`${path}/jobs`, {
        method: 'POST',
        body: JSON.stringify({
          id,
          kind,
          apiKey: key,
          input: kind === 'response' ? ['hello'] : ['hello', 'world'],
          maxCostMicros: budget,
          acceptProviderRetention: true,
        }),
      })
    },
    hook(delivery: string, changed = false, stale = false) {
      const body = JSON.stringify({ type: 'response.completed', data: { id: 'resp_local' } })
      const time = Math.floor(clock / 1000) - (stale ? 301 : 0)
      const mac = createHmac('sha256', signingBytes)
        .update(`${delivery}.${String(time)}.${body}`)
        .digest('base64')

      return app.request('/webhook', {
        method: 'POST',
        body: changed ? `${body}\n` : body,
        headers: {
          'webhook-id': delivery,
          'webhook-timestamp': String(time),
          'webhook-signature': `v1,${mac}`,
        },
      })
    },
  }
}
