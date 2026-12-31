import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { readOnce } from './reads'

const user = { id: '507f1f77bcf86cd799439011', email: 'ada@example.com', name: 'Ada' }

useIdentity({ authenticateToken: async () => ({ user, provider: 'nuphos' }) as never })

test('a GET asks the database once for the same thing, and what writes always asks again', async () => {
  let asked = 0
  const read = () => Promise.resolve(++asked)
  const app = new Hono()

  app.on(['GET', 'POST'], '/', requireAuth, async (c) =>
    c.json([await readOnce('a', read), await readOnce('a', read)]),
  )
  const answer = async (method: string) =>
    (await app.request('/', { method, headers: { Authorization: 'Bearer t' } })).json()

  expect(await answer('GET')).toEqual([1, 1])
  expect(await answer('GET')).toEqual([2, 2])
  expect(await answer('POST')).toEqual([3, 4])
})
