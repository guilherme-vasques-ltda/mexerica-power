// What the app may promise on the deletion screen, over the real route and a real database.
import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { errorHandler } from '@/lib/errors'

const { closeDb, connectDb, db } = await import('@/lib/db')
const { signInWithVerifiedEmail } = await import('@/lib/identity')
const { users } = await import('@/lib/identity/shared')
const { createUserSession } = await import('@/lib/identity/sessions')
const { auth } = await import('@/routes/auth')
const app = new Hono().onError(errorHandler).route('/auth', auth)
const was = config.mexericaAccountErasure

beforeAll(connectDb)
afterAll(async () => {
  config.mexericaAccountErasure = was
  await closeDb()
})

test('only a server that erases the whole account says so', async () => {
  const user = await signInWithVerifiedEmail(`${randomBytes(6).toString('hex')}@example.com`)
  const token = await createUserSession(user.id)

  for (const [mode, fullErasure] of [
    ['off', false],
    ['count', false],
    ['erase', true],
  ] as const) {
    config.mexericaAccountErasure = { mode }
    const response = await app.request('/auth/account-deletion', {
      headers: { Authorization: `Bearer ${token}` },
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ request: null, fullErasure, appleEndsByHand: false })
  }
})

test('only an erased account is told as erased, with no sign-in', async () => {
  const user = await signInWithVerifiedEmail(`${randomBytes(6).toString('hex')}@example.com`)
  const requests = db().collection<{ _id: string; status: string }>('account_deletion_requests')
  const erased = async (id: string) => {
    const response = await app.request(`/auth/account-erased/${id}`)

    expect(response.status).toBe(200)

    return response.json()
  }

  expect(await erased(user.id)).toEqual({ erased: false })
  expect(await erased('not-an-id')).toEqual({ erased: false })
  await requests.insertOne({ _id: user.id, status: 'requested' })
  expect(await erased(user.id)).toEqual({ erased: false })
  await requests.updateOne({ _id: user.id }, { $set: { status: 'completed' } })
  expect(await erased(user.id)).toEqual({ erased: false })
  await users().deleteOne({ _id: new ObjectId(user.id) })
  expect(await erased(user.id)).toEqual({ erased: true })
  await requests.deleteOne({ _id: user.id })
  expect(await erased(user.id)).toEqual({ erased: false })
})
