import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'

import type * as dbActual from '@/lib/db'

const teamId = new ObjectId()
const stored = {
  _id: new ObjectId(),
  teamId,
  name: 'Orders',
  engine: 'mongodb',
  environment: 'production',
  tags: [],
  networkMode: 'public',
  relations: [],
  access: { memberAllowList: ['ana'], agentPolicy: 'read-only' },
}
let audits = 0

useDb({
  db: (() => ({
    collection: () => ({
      find: () => ({ sort: () => ({ toArray: () => Promise.resolve([stored]) }) }),
      findOne: () => Promise.resolve(stored),
      insertOne: () => {
        audits += 1

        return Promise.reject(new Error('reached the query'))
      },
    }),
  })) as unknown as typeof dbActual.db,
})

const { databaseConnectionsRoutes } = await import('@/routes/database-connections')

type Caller = { userId: string; owner?: string; role?: 'ADMINISTRATOR' | 'EDITOR' }

function app({ userId, owner, role = 'EDITOR' }: Caller) {
  const root = new Hono()

  root.use('*', async (c, next) => {
    const set = c.set.bind(c) as (key: string, value: unknown) => void

    set('teamId', teamId.toHexString())
    set('userId', userId)
    set('teamRole', role)
    if (owner) set('conversationAgent', { userId, sessionId: 's1', conversationOwnerUserId: owner })
    await next()
  })
  root.route('/', databaseConnectionsRoutes)

  return root.onError(errorHandler)
}

async function reach(caller: Caller) {
  const target = app(caller)
  const id = stored._id.toHexString()
  const list = (await (await target.request('/')).json()) as {
    connections: unknown[]
    notice?: string
  }
  const detail = await target.request(`/${id}`)
  const before = audits

  await target.request(`/${id}/query/mongodb`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation: 'find', database: 'shop', collection: 'orders' }),
  })

  return {
    listed: list.connections.length,
    notice: list.notice,
    detail: detail.status,
    message: detail.ok
      ? ''
      : ((await detail.json()) as { error: { message: string } }).error.message,
    queried: audits > before,
  }
}

describe('a database limited to a list of people', () => {
  test.each<[string, Caller]>([
    ['in the app', { userId: 'ana' }],
    ['in a conversation of their own', { userId: 'ana', owner: 'ana' }],
  ])('serves someone on the list %s', async (_, caller) => {
    expect(await reach(caller)).toEqual({
      listed: 1,
      notice: undefined,
      detail: 200,
      message: '',
      queried: true,
    })
  })

  test('keeps serving an administrator in a conversation of their own', async () => {
    expect(await reach({ userId: 'admin', owner: 'admin', role: 'ADMINISTRATOR' })).toMatchObject({
      listed: 1,
      detail: 200,
      queried: true,
    })
  })

  test.each<[string, Caller]>([
    ['a member on the list', { userId: 'ana', owner: 'beto' }],
    ['an administrator', { userId: 'admin', owner: 'beto', role: 'ADMINISTRATOR' }],
  ])('needs the owner of the conversation on it when %s writes', async (_, caller) => {
    const result = await reach(caller)

    expect(result).toMatchObject({ listed: 0, detail: 403, queried: false })
    expect(result.notice).toContain('ask an Administrator to add the owner')
    expect(result.notice).toContain('open a conversation of your own')
    expect(result.notice).not.toContain('Tell the person')
    expect(result.message).toBe(result.notice ?? '')
  })
})
