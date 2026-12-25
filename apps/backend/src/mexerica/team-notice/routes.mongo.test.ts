import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'

import { createTeamNoticeRoutes } from './routes'
import { TEAM_NOTICE_TEAM_DATA } from './store'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)
const DAY = 86_400_000
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString()

type Who = { role?: string; team?: string; user?: string; cli?: boolean; agent?: boolean }
type Body = { notice: { text: string; revision: string; until: string } | null; maxChars: number }

describe.skipIf(!hasMongo)('team notice with MongoDB', () => {
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_team_notice_${new ObjectId().toHexString()}`

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
  })
  beforeEach(() => db().collection('mexerica_team_notices').deleteMany({}))
  afterAll(async () => {
    if (db().databaseName === testDb) await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  function call(method: string, body?: unknown, who: Who = {}, query = '') {
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('teamId', who.team ?? 'team-a')
      c.set('userId', who.user ?? 'ana')
      c.set('teamRole', (who.role ?? 'ADMINISTRATOR') as never)
      if (who.cli) c.set('cliToken', { kind: 'personal' } as never)
      if (who.agent) c.set('agentRun', {} as never)
      await next()
    })
    app.route(
      '/',
      createTeamNoticeRoutes(async (c, next) => {
        if (c.get('teamRole') !== 'ADMINISTRATOR') throw new AppError(403, 'forbidden', 'No')
        await next()
      }),
    )

    return app.request(`/${query}`, {
      method,
      ...(body
        ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }
        : {}),
    })
  }
  const read = async (who?: Who) => (await (await call('GET', undefined, who)).json()) as Body
  const publish = async (text: string, seen: string | null = null, who?: Who) =>
    call('PUT', { text, until: inDays(7), seen }, who)

  test('everyone in the team reads it as plain text; another team never does', async () => {
    expect(await read()).toEqual({ version: 1, maxChars: 200, notice: null } as never)
    expect((await publish('  Sexta  não tem\nexpediente. <b>Oi</b> ')).status).toBe(200)
    expect((await read({ role: 'VIEWER' })).notice?.text).toBe(
      'Sexta não tem expediente. <b>Oi</b>',
    )
    expect((await read({ team: 'TEAM-A' })).notice).not.toBeNull()
    expect((await read({ team: 'team-b' })).notice).toBeNull()
  })

  test('only an administrator signed in to the app writes, and no token reads', async () => {
    for (const who of [{ role: 'EDITOR' }, { role: 'VIEWER' }, { cli: true }, { agent: true }])
      expect((await publish('Oi', null, who)).status).toBe(403)
    expect((await read()).notice).toBeNull()
    for (const who of [{ cli: true }, { agent: true }])
      expect((await call('GET', undefined, who)).status).toBe(403)
  })

  test('refuses an empty or long text, a bad date and a key, and keeps nothing', async () => {
    const key = `ghp_${'a1B2c3D4e5F6'.repeat(3)}`

    for (const body of [
      { text: '   ', until: inDays(7), seen: null },
      { text: '\u200B\u2060 \u3164\u2800', until: inDays(7), seen: null },
      { text: 'a'.repeat(201), until: inDays(7), seen: null },
      { text: 'Oi', until: inDays(-1), seen: null },
      { text: 'Oi', until: inDays(200), seen: null },
      { text: 'Oi', seen: null },
      { text: `A chave é ${key}`, until: inDays(7), seen: null },
      { text: 'Wi-Fi password: Tr0ub4dor&3xK9', until: inDays(7), seen: null },
      { text: 'password: q8Zr2LmX9vKt4WpYb7NcD3sHf6JgA1eU', until: inDays(7), seen: null },
    ])
      expect([400, 422]).toContain((await call('PUT', body)).status)
    expect((await read()).notice).toBeNull()
    expect((await publish('a'.repeat(200))).status).toBe(200)
  })

  test('takes a link to a shared document', async () => {
    const link =
      'https://docs.google.com/document/d/1aBcD3fGhIjKlMnOpQrStUvWxYz0123456789AbCdEfG/edit'

    expect((await publish(`Escala: ${link}`)).status).toBe(200)
    expect((await read()).notice?.text).toBe(`Escala: ${link}`)
  })

  test('the second of two administrators is told, and erases nothing unseen', async () => {
    const [one, two] = await Promise.all([publish('Um'), publish('Dois', null, { user: 'bia' })])

    expect([one.status, two.status].sort((a, b) => a - b)).toEqual([200, 409])
    const first = (await read()).notice!
    const next = (await (await publish('Três', first.revision)).json()) as Body

    expect(next.notice?.revision).not.toBe(first.revision)
    expect((await publish('Quatro', first.revision)).status).toBe(409)
    expect((await call('DELETE', undefined, {}, `?seen=${first.revision}`)).status).toBe(409)
    expect((await read()).notice?.text).toBe('Três')
    const seen = `?seen=${next.notice!.revision}`

    expect((await call('DELETE', undefined, { role: 'EDITOR' }, seen)).status).toBe(403)
    expect((await call('DELETE', undefined, {}, seen)).status).toBe(200)
    expect((await call('DELETE', undefined, {}, seen)).status).toBe(200)
    expect((await read()).notice).toBeNull()
  })

  test('an expired notice is gone and makes room for the next', async () => {
    await publish('Velho')
    await db()
      .collection('mexerica_team_notices')
      .updateOne({}, { $set: { until: new Date(Date.now() - 1000) } })
    expect((await read()).notice).toBeNull()
    expect((await publish('Novo')).status).toBe(200)
    expect((await read()).notice?.text).toBe('Novo')
  })

  test('goes with the team or with the account that wrote it', async () => {
    await publish('A')
    await publish('B', null, { team: 'team-b', user: 'bia' })
    await TEAM_NOTICE_TEAM_DATA.eraseTeam?.('Team-A')
    expect((await read()).notice).toBeNull()
    expect((await read({ team: 'team-b' })).notice?.text).toBe('B')
    await TEAM_NOTICE_TEAM_DATA.eraseAccount?.('bia')
    expect((await read({ team: 'team-b' })).notice).toBeNull()
  })
})
