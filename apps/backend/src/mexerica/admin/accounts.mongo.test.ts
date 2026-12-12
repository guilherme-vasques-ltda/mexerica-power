import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { userSessions } from '@/lib/identity/sessions'
import { teams } from '@/lib/identity/shared'

import { recordSignInCountry } from '../sign-in-country'

import { listAccounts } from './accounts'
import { registerMexericaAdminRoutes } from './routes'

import type { AdminVars } from '@/routes/admin/auth'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const leakMarker = `hash_${randomBytes(6).toString('hex')}`
const NOW = new Date('2099-03-20T12:00:00Z')
const at = (days: number) => new Date(NOW.getTime() - days * 86_400_000)
const mail = (name: string) => `${name}.${tag}@example.test`
const ana = new ObjectId()
const bruno = new ObjectId()
const carla = new ObjectId()
const gone = new ObjectId()
const team = new ObjectId()
const goneTeam = new ObjectId()
/** Untyped: the country fields are Mexerica's, not part of the inherited account type. */
const users = () => db().collection<Record<string, unknown>>('users')
const base = { avatarURL: '', username: '', language: 'pt-BR', updatedAt: NOW }

function app() {
  const routes = new Hono<{ Variables: AdminVars }>()

  routes.use('*', async (c, next) => {
    c.set('adminUserId', 'admin-1')
    await next()
  })
  registerMexericaAdminRoutes(routes)
  routes.onError(errorHandler)

  return routes
}

describe.skipIf(!mongoEnabled)('the accounts list', () => {
  beforeAll(async () => {
    await connectDb()
    await users().insertMany([
      {
        ...base,
        _id: ana,
        email: mail('ana'),
        name: `Ana ${tag}`,
        createdAt: at(10),
        googleID: 'g-1',
        passwordHash: leakMarker,
        countryCode: 'BR',
        lastSignInCountry: 'PT',
      },
      {
        ...base,
        _id: bruno,
        email: mail('bruno'),
        name: `Bruno ${tag}`,
        createdAt: at(5),
        appleID: 'a-1',
      },
      { ...base, _id: carla, email: mail('carla'), name: `Carla ${tag}`, createdAt: at(1) },
      {
        ...base,
        _id: gone,
        email: mail('gone'),
        name: `Gone ${tag}`,
        createdAt: at(2),
        deletedAt: at(1),
      },
    ])
    await teams().insertMany([
      {
        _id: team,
        name: `Acme ${tag}`,
        avatarUrl: '',
        ownerID: ana,
        contactEmails: [],
        members: [
          { userId: ana, role: 'ADMINISTRATOR', joinedAt: at(10) },
          { userId: bruno, role: 'EDITOR', joinedAt: at(5) },
          { userId: carla, role: 'VIEWER', joinedAt: at(1), deletedAt: at(0.5) },
        ],
        createdAt: at(10),
        updatedAt: NOW,
      },
      {
        _id: goneTeam,
        name: `Closed ${tag}`,
        avatarUrl: '',
        ownerID: ana,
        contactEmails: [],
        members: [{ userId: ana, role: 'ADMINISTRATOR', joinedAt: at(10) }],
        createdAt: at(10),
        updatedAt: NOW,
        deletedAt: at(1),
      },
    ] as never)
    await agentConversations().insertOne({
      sessionId: `session_${tag}`,
      userId: ana.toHexString(),
      title: 'Never shown',
      firstMessage: 'a private sentence',
      messageCount: 1,
      createdAt: at(8),
      lastActiveAt: at(3),
    } as never)
    await userSessions().insertOne({
      _id: new ObjectId(),
      secretHash: `hash_${tag}`,
      userId: bruno.toHexString(),
      createdAt: at(4),
      lastUsedAt: at(0.5),
      expiresAt: new Date(NOW.getTime() + 86_400_000),
      country: 'AR',
      ip: '203.0.113.9',
    })
  })

  afterAll(async () => {
    await users().deleteMany({ _id: { $in: [ana, bruno, carla, gone] } })
    await teams().deleteMany({ _id: { $in: [team, goneTeam] } })
    await agentConversations().deleteMany({ sessionId: `session_${tag}` })
    await userSessions().deleteMany({ secretHash: `hash_${tag}` })
    await closeDb()
  })

  test('shows who each account is, how it signs in, its teams, last use and country', async () => {
    const { accounts } = await listAccounts({ q: tag, sort: 'created', order: 'asc' }, NOW)

    expect(accounts.map((row) => row.name)).toEqual([`Ana ${tag}`, `Bruno ${tag}`, `Carla ${tag}`])
    const [a, b, c] = accounts

    expect(a).toMatchObject({
      email: mail('ana'),
      signInMethods: ['email', 'google'],
      teams: [{ id: team.toHexString(), name: `Acme ${tag}` }],
      lastUseAt: at(3).toISOString(),
      signupCountry: 'BR',
      lastCountry: 'PT',
      language: 'pt-BR',
    })
    expect(b).toMatchObject({
      signInMethods: ['apple'],
      teams: [{ name: `Acme ${tag}` }],
      lastUseAt: at(0.5).toISOString(),
      signupCountry: null,
      lastCountry: 'AR',
    })
    expect(c).toMatchObject({
      signInMethods: [],
      teams: [],
      lastUseAt: null,
      signupCountry: null,
      lastCountry: null,
    })
  })

  test('never carries a password hash, an address or what anyone wrote', async () => {
    const text = JSON.stringify(await listAccounts({ q: tag }, NOW))

    expect(text).not.toContain(leakMarker)
    expect(text).not.toContain('203.0.113.9')
    expect(text).not.toContain('private sentence')
    expect(text).not.toContain('Never shown')
  })

  test('leaves out deleted accounts and finds by e-mail or name, whatever the case', async () => {
    expect((await listAccounts({ q: mail('gone') }, NOW)).accounts).toEqual([])
    expect((await listAccounts({ q: mail('BRUNO') }, NOW)).accounts.map((r) => r.id)).toEqual([
      bruno.toHexString(),
    ])
    expect((await listAccounts({ q: `carla ${tag}` }, NOW)).accounts).toHaveLength(1)
    expect(
      (await listAccounts({ q: '.*' }, NOW)).accounts.filter((r) =>
        r.email.endsWith(`${tag}@example.test`),
      ),
    ).toEqual([])
  })

  test('orders by sign-up date, last use, e-mail or name, both ways, and pages', async () => {
    const ids = async (sort: 'created' | 'lastUse' | 'email' | 'name', order: 'asc' | 'desc') =>
      (await listAccounts({ q: tag, sort, order }, NOW)).accounts.map((r) => r.name.split(' ')[0])

    expect(await ids('created', 'desc')).toEqual(['Carla', 'Bruno', 'Ana'])
    expect(await ids('lastUse', 'desc')).toEqual(['Bruno', 'Ana', 'Carla'])
    expect(await ids('lastUse', 'asc')).toEqual(['Carla', 'Ana', 'Bruno'])
    expect(await ids('email', 'asc')).toEqual(['Ana', 'Bruno', 'Carla'])
    expect(await ids('name', 'desc')).toEqual(['Carla', 'Bruno', 'Ana'])
    const first = await listAccounts({ q: tag, sort: 'email', order: 'asc', limit: 2 }, NOW)
    const second = await listAccounts(
      { q: tag, sort: 'email', order: 'asc', limit: 2, cursor: first.nextCursor ?? '' },
      NOW,
    )

    expect(first).toMatchObject({ total: 3, hasMore: true, nextCursor: '2' })
    expect(second.accounts.map((r) => r.name.split(' ')[0])).toEqual(['Carla'])
    expect(second.hasMore).toBe(false)
  })

  test('the route serves it to an admin', async () => {
    const response = await app().request(`/mexerica/accounts?q=${tag}&sort=name&order=asc`)
    const body = (await response.json()) as { accounts: { name: string }[] }

    expect(response.status).toBe(200)
    expect(body.accounts).toHaveLength(3)
  })

  test('a sign-in keeps only the two-letter country: the sign-up one once, the latest each time', async () => {
    await recordSignInCountry(carla.toHexString(), at(0).toISOString(), 'BR', NOW.getTime())
    await recordSignInCountry(carla.toHexString(), at(0).toISOString(), 'US', NOW.getTime())
    const row = await users().findOne({ _id: carla })

    expect(row).toMatchObject({ countryCode: 'BR', lastSignInCountry: 'US' })
    expect(Object.keys(row ?? {}).filter((key) => /ip|address/i.test(key))).toEqual([])

    await recordSignInCountry(bruno.toHexString(), at(5).toISOString(), 'CL', NOW.getTime())
    expect(await users().findOne({ _id: bruno })).toMatchObject({ lastSignInCountry: 'CL' })
    expect((await users().findOne({ _id: bruno }))?.countryCode).toBeUndefined()
  })
})
