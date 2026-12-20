// The team's cloud machine accounts against MongoDB: what the app is told (the contract), who may
// connect, change and remove an account, and that the key never comes back nor shows in the row.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { isStepUpRoute } from '@/lib/identity/step-up'

import { boxDriverRegistry } from '../box-drivers/registry'
import { fakeBoxDriver } from '../box-drivers/testing'

import { createBoxAccountRoutes } from './routes'
import { boxAccountKey, boxAccountsCollection } from './store'

import type { NuphosTeamRole } from '@/lib/identity/types'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const teamId = `team-${randomUUID()}`
const KEY = 'ak_live_0123456789abcdef'
const NEW_KEY = 'ak_live_fedcba9876543210'
const verified: string[] = []
const agent = {
  ...fakeBoxDriver('agent').driver,
  account: {
    verifyKey: async (key: string) => {
      verified.push(key)
      if (key.includes('refused')) {
        const { AppError } = await import('@/lib/errors')

        throw new AppError(400, 'bad', `provider says no to ${key}`)
      }
      if (key.includes('down')) throw new Error(`socket hang up with ${key}`)
    },
    costNotice: 'auto_recharge' as const,
  },
}
const machinesOn: Record<string, string[]> = {}
const limits = { maxRunning: 2, sizes: ['small'], autoStopHours: 8, createsPerDay: 5 }

function app(role: NuphosTeamRole) {
  const outer = new Hono<{ Variables: TeamAuthVariables }>()

  outer.onError(errorHandler)
  outer.use('*', async (c, next) => {
    c.set('teamId', teamId)
    c.set('userId', 'u1')
    c.set('teamRole', role)
    await next()
  })
  outer.route(
    '/',
    createBoxAccountRoutes({
      drivers: boxDriverRegistry([agent, fakeBoxDriver('plain').driver]),
      machinesOn: async (_team, id) => machinesOn[id] ?? [],
    }),
  )

  return outer
}

const send = (role: NuphosTeamRole, method: string, path: string, body?: unknown) =>
  app(role).request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

describe.skipIf(!mongoEnabled)('cloud machine accounts with MongoDB', () => {
  let saved: string | undefined

  beforeAll(async () => {
    saved = process.env.LINODE_BYOK_ENCRYPTION_KEY
    process.env.LINODE_BYOK_ENCRYPTION_KEY ??= '11'.repeat(32)
    await connectDb()
  })

  afterAll(async () => {
    await boxAccountsCollection().deleteMany({ teamId })
    if (saved === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
    await closeDb()
  })

  test('announces the providers that take an account, and none of the others', async () => {
    const response = await send('EDITOR', 'GET', '/')

    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({
      version: 1,
      providers: [{ id: 'agent', costNotice: 'auto_recharge', usdCap: false }],
      accounts: [],
    })
  })

  test('a member cannot connect, change or remove an account', async () => {
    const bind = await send('EDITOR', 'POST', '/', {
      provider: 'agent',
      label: 'Team',
      apiKey: KEY,
      limits,
    })

    expect(bind.status).toBe(403)
    expect(verified).toEqual([])
    expect(await boxAccountsCollection().countDocuments({ teamId })).toBe(0)
  })

  test('an administrator connects one; the key is checked, sealed and never comes back', async () => {
    const response = await send('ADMINISTRATOR', 'POST', '/', {
      provider: 'agent',
      label: 'Team',
      apiKey: KEY,
      limits,
    })
    const text = await response.text()

    expect(response.status).toBe(201)
    expect(verified).toEqual([KEY])
    expect(text).not.toContain(KEY)
    const view = JSON.parse(text) as Record<string, unknown> & { id: string }

    expect(view).toEqual({
      id: expect.any(String),
      provider: 'agent',
      label: 'Team',
      limits,
      createdAt: expect.any(String),
    })
    const row = await boxAccountsCollection().findOne({ teamId })

    expect(JSON.stringify(row)).not.toContain(KEY)
    expect(await boxAccountKey(teamId, view.id)).toBe(KEY)
    const list = await (await send('EDITOR', 'GET', '/')).text()

    expect(list).not.toContain(KEY)
    expect(list).not.toContain('ciphertext')
    expect(JSON.parse(list).accounts).toEqual([view])
  })

  test('a refused or unreachable key changes nothing and is not repeated in the error', async () => {
    for (const [apiKey, status, code] of [
      ['ak_refused_0123456789', 400, 'box_account_key_rejected'],
      ['ak_down_0123456789ab', 503, 'box_provider_unavailable'],
    ] as const) {
      const response = await send('ADMINISTRATOR', 'POST', '/', {
        provider: 'agent',
        label: 'Other',
        apiKey,
        limits,
      })
      const text = await response.text()

      expect(response.status).toBe(status)
      expect(JSON.parse(text)).toMatchObject({ error: { code } })
      expect(text).not.toContain(apiKey)
    }
    expect(await boxAccountsCollection().countDocuments({ teamId })).toBe(1)
  })

  test('a provider without accounts, or a dollar cap it cannot report, is refused', async () => {
    const plain = await send('ADMINISTRATOR', 'POST', '/', {
      provider: 'plain',
      label: 'X',
      apiKey: KEY,
      limits,
    })
    const capped = await send('ADMINISTRATOR', 'POST', '/', {
      provider: 'agent',
      label: 'X',
      apiKey: KEY,
      limits: { ...limits, usdPerDay: 5 },
    })

    expect(plain.status).toBe(400)
    expect(capped.status).toBe(400)
    expect(await boxAccountsCollection().countDocuments({ teamId })).toBe(1)
  })

  test('an administrator changes the limits and the key; a member cannot', async () => {
    const row = await boxAccountsCollection().findOne({ teamId })
    const id = row?._id ?? ''
    const member = await send('EDITOR', 'PATCH', `/${id}`, { apiKey: NEW_KEY })

    expect(member.status).toBe(403)
    expect(await boxAccountKey(teamId, id)).toBe(KEY)
    const response = await send('ADMINISTRATOR', 'PATCH', `/${id}`, {
      apiKey: NEW_KEY,
      limits: { ...limits, maxRunning: 1 },
    })
    const text = await response.text()

    expect(response.status).toBe(200)
    expect(text).not.toContain(NEW_KEY)
    expect(JSON.parse(text)).toMatchObject({ limits: { maxRunning: 1 } })
    expect(await boxAccountKey(teamId, id)).toBe(NEW_KEY)
  })

  test('an account with machines on it stays; without them an administrator removes it', async () => {
    const id = (await boxAccountsCollection().findOne({ teamId }))?._id ?? ''

    machinesOn[id] = ['d1']
    expect((await send('ADMINISTRATOR', 'DELETE', `/${id}`)).status).toBe(409)
    machinesOn[id] = []
    expect((await send('EDITOR', 'DELETE', `/${id}`)).status).toBe(403)
    expect((await send('ADMINISTRATOR', 'DELETE', `/${id}`)).status).toBe(204)
    expect(await boxAccountsCollection().countDocuments({ teamId })).toBe(0)
  })

  test('an envelope copied onto another account opens nowhere', async () => {
    const a = (await (
      await send('ADMINISTRATOR', 'POST', '/', {
        provider: 'agent',
        label: 'A',
        apiKey: KEY,
        limits,
      })
    ).json()) as { id: string }
    const b = (await (
      await send('ADMINISTRATOR', 'POST', '/', {
        provider: 'agent',
        label: 'B',
        apiKey: NEW_KEY,
        limits,
      })
    ).json()) as { id: string }
    const rowA = await boxAccountsCollection().findOne({ _id: a.id })

    await boxAccountsCollection().updateOne({ _id: b.id }, { $set: { secret: rowA?.secret } })
    await expect(boxAccountKey(teamId, b.id)).rejects.toMatchObject({
      code: 'box_account_key_unreadable',
    })
  })
})

test('connecting, changing or removing an account asks for a recent sign-in; reading does not', () => {
  expect(isStepUpRoute('POST', '/teams/t1/box-accounts')).toBe(true)
  expect(isStepUpRoute('PATCH', '/teams/t1/box-accounts/0b4c')).toBe(true)
  expect(isStepUpRoute('DELETE', '/teams/t1/box-accounts/0b4c')).toBe(true)
  expect(isStepUpRoute('DELETE', '/teams/t1/box-accounts')).toBe(false)
  expect(isStepUpRoute('GET', '/teams/t1/box-accounts')).toBe(false)
})
