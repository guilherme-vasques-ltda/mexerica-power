// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useByosSecrets } from '@/lib/test/doubles/byos-secrets'
import { useModels } from '@/lib/test/doubles/models'

import type { TeamAuthVariables } from '@/middleware/auth'

const TEAM_ID = new ObjectId()
const savedFetch = globalThis.fetch
const updates: Record<string, Record<string, unknown>>[] = []

useModels({
  teamByosBindings: (() => ({
    // MongoDB refuses an update whose operators share a path, even when nothing is inserted.
    updateOne: (_filter: unknown, update: Record<string, Record<string, unknown>>) => {
      const paths = Object.values(update).flatMap((fields) => Object.keys(fields))

      if (new Set(paths).size !== paths.length)
        return Promise.reject(Object.assign(new Error('conflicting paths'), { code: 40 }))
      updates.push(update)

      return Promise.resolve({})
    },
  })) as never,
})
useByosSecrets({ encryptUpstashSecret: (key: string) => `sealed:${key}` })

const { upstashAccountsRoutes } = await import('@/routes/upstash-accounts')

afterEach(() => {
  globalThis.fetch = savedFetch
})

test('an administrator binds an account with valid credentials', async () => {
  globalThis.fetch = (() => Promise.resolve(Response.json([]))) as unknown as typeof fetch
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', TEAM_ID.toHexString())
    c.set('teamRole', 'ADMINISTRATOR')
    c.set('userId', 'user-1')
    await next()
  })
  app.route('/', upstashAccountsRoutes)
  const response = await app.request('/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ label: 'Cache', email: 'ops@example.com', apiKey: 'key' }),
  })

  expect(response.status).toBe(201)
  expect(await response.json()).toMatchObject({ label: 'Cache', email: 'ops@example.com' })
  expect(updates).toHaveLength(1)
  expect(updates[0]).toMatchObject({
    $push: { upstashAccounts: { email: 'ops@example.com', encryptedApiKey: 'sealed:key' } },
    $setOnInsert: { awsRoles: [] },
  })
})
