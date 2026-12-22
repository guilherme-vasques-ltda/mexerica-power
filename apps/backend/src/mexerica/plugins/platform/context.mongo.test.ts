// Plugin ctx: namespaces, quota, sealed secrets, denied network and activity. Needs TEST_MONGODB_URI.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { validManifest } from '@mexerica/plugin-sdk/testing'

import { MEXERICA_TEAM_DATA } from '../../team-data/registry'

import { ACTIVITY_COLLECTION, opaqueActor, pluginActivity } from './activity'
import { QUOTA, VALUES_COLLECTION, createContext, secretsStatus, writeSecret } from './context'

import type { ContextDeps } from './context'

const run = new ObjectId().toHexString()
const teamA = `team-a-${run}`
const teamB = `team-b-${run}`
const MARKER = `SYNTHETIC-SECRET-MARKER-${run}`
const manifest = validManifest({
  settings: [
    { key: 'density', type: 'enum', label: 'Density', options: ['compact', 'roomy'] },
    { key: 'limit', type: 'number', label: 'Limit', default: 5 },
  ],
})
const savedKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const logs: string[] = []
const deps: Partial<ContextDeps> = {
  log: (record) => logs.push(JSON.stringify(record)),
}
const open = (teamId = teamA, instanceId = 'main', controller = new AbortController()) =>
  createContext({ manifest, teamId, instanceId, signal: controller.signal, actor: 'user-1', deps })
const ns = (teamId = teamA, instanceId = 'main') => ({ teamId, pluginId: manifest.id, instanceId })
const dump = async () =>
  JSON.stringify([
    await db()
      .collection(VALUES_COLLECTION)
      .find({ teamId: { $in: [teamA, teamB] } })
      .toArray(),
    await db()
      .collection(ACTIVITY_COLLECTION)
      .find({ teamId: { $in: [teamA, teamB] } })
      .toArray(),
  ])

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  await connectDb()
  process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'a1'.repeat(32)
})
afterEach(() => {
  process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'a1'.repeat(32)
})
afterAll(async () => {
  for (const name of [VALUES_COLLECTION, ACTIVITY_COLLECTION])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: [teamA, teamB] } })
  if (savedKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
  else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = savedKey
  await closeDb()
})

describe('storage', () => {
  test('a value is readable only inside its team, plugin and instance', async () => {
    await open().storage.collection('notes').put('n1', { title: 'a', tag: 'x' })

    expect(await open().storage.collection('notes').get('n1')).toEqual({ title: 'a', tag: 'x' })
    expect(await open(teamB).storage.collection('notes').get('n1')).toBeUndefined()
    expect(await open(teamA, 'other').storage.collection('notes').get('n1')).toBeUndefined()
    expect(await open(teamB).storage.collection('notes').find()).toEqual([])
    expect(await open().storage.collection('notes').find({ tag: 'x' })).toHaveLength(1)
    expect(await open().storage.collection('notes').find({ tag: 'y' })).toHaveLength(0)
  })

  test('filters take plain equality only, and reserved or malformed names are refused', async () => {
    const notes = open().storage.collection('notes')

    await expect(notes.find({ tag: { $ne: 'x' } as never })).rejects.toMatchObject({
      reason: 'invalid_input',
    })
    await expect(notes.find({ $where: 'x' } as never)).rejects.toMatchObject({
      reason: 'invalid_input',
    })
    expect(() => open().storage.collection('$secrets')).toThrow()
    await expect(notes.put('a', { $bad: 1 } as never)).rejects.toMatchObject({
      reason: 'invalid_input',
    })
  })

  test('quota stops a value that is too big and a namespace with too many documents', async () => {
    const quota = open(teamB, 'quota').storage.collection('bulk')

    await expect(quota.put('big', { text: 'x'.repeat(QUOTA.valueBytes) })).rejects.toMatchObject({
      reason: 'quota_exceeded',
    })
    const total = QUOTA.totalBytes / (QUOTA.valueBytes - 100)
    let refused = false

    for (let i = 0; i <= Math.ceil(total) + 1 && !refused; i++) {
      await quota
        .put(`k${i}`, { text: 'x'.repeat(QUOTA.valueBytes - 200) })
        .catch((e: { reason: string }) => {
          refused = e.reason === 'quota_exceeded'
        })
    }
    expect(refused).toBe(true)
    expect(await open(teamA, 'quota').storage.collection('bulk').find()).toEqual([])
  })
})

describe('settings', () => {
  test('are validated against the declaration and merged with defaults', async () => {
    const ctx = open(teamA, 's1')

    expect(await ctx.settings.get()).toEqual({ limit: 5 })
    await ctx.settings.update({ density: 'compact' })
    expect(await ctx.settings.get()).toEqual({ limit: 5, density: 'compact' })
    await expect(ctx.settings.update({ density: 'wide' })).rejects.toMatchObject({
      reason: 'invalid_input',
    })
    await expect(ctx.settings.update({ nope: 1 })).rejects.toMatchObject({
      reason: 'invalid_input',
    })
    expect(await open(teamB, 's1').settings.get()).toEqual({ limit: 5 })
  })
})

describe('secrets', () => {
  test('the unavailable key blocks writing, use and activation checks', async () => {
    delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY

    await expect(writeSecret(ns(), manifest, 'NOTES_TOKEN', MARKER)).rejects.toMatchObject({
      reason: 'key_unavailable',
    })
    expect(await secretsStatus(ns(), manifest)).toBe('key_unavailable')
    await expect(
      open().secrets.use('NOTES_TOKEN', {
        request: { url: 'https://api.example.com/x' },
        attach: { header: 'authorization', scheme: 'bearer' },
      }),
    ).rejects.toMatchObject({ reason: 'key_unavailable' })
  })

  test('a stored secret is sealed, never returned, and only usable in its own namespace', async () => {
    const owner = ns(teamA, 'sec')

    expect(await secretsStatus(owner, manifest)).toBe('secret_missing')
    await writeSecret(owner, manifest, 'NOTES_TOKEN', MARKER, undefined, 'user-1')
    expect(await secretsStatus(owner, manifest)).toBe('ok')
    await expect(writeSecret(owner, manifest, 'OTHER', MARKER)).rejects.toMatchObject({
      reason: 'not_declared',
    })

    const ctx = open(teamA, 'sec')
    const request = {
      request: { url: 'https://api.example.com/x' },
      attach: { header: 'authorization', scheme: 'bearer' as const },
    }

    expect(await ctx.secrets.has('NOTES_TOKEN')).toBe(true)
    expect(await ctx.secrets.has('UNDECLARED')).toBe(false)
    expect(await open(teamB, 'sec').secrets.has('NOTES_TOKEN')).toBe(false)
    await expect(ctx.secrets.use('NOTES_TOKEN', request)).rejects.toMatchObject({
      reason: 'network_unavailable',
    })
    await expect(open(teamB, 'sec').secrets.use('NOTES_TOKEN', request)).rejects.toMatchObject({
      reason: 'secret_missing',
    })
  })

  test('the marker appears in no return value, error, log, activity or export', async () => {
    const seen: string[] = []
    const ctx = open(teamA, 'sec')

    ctx.logger.info('secret_checked', { has: true, count: 1 })
    ctx.logger.warn(`oops ${MARKER}`, { [MARKER]: 1, note: MARKER } as never)
    seen.push(
      String(await ctx.secrets.has('NOTES_TOKEN')),
      JSON.stringify(await ctx.settings.get()),
    )
    try {
      await ctx.secrets.use('NOTES_TOKEN', {
        request: { url: `https://api.example.com/${MARKER}` },
        attach: { header: 'authorization', scheme: 'raw' },
      })
    } catch (error) {
      seen.push(String(error), JSON.stringify(error))
    }
    seen.push(logs.join('\n'), await dump(), JSON.stringify(await pluginActivity.forTeam(teamA)))
    const sealed = await db()
      .collection(VALUES_COLLECTION)
      .findOne({ teamId: teamA, collection: '$secrets' })

    expect(sealed).toBeTruthy()
    for (const text of seen) expect(text).not.toContain(MARKER)
    expect(JSON.stringify(sealed)).not.toContain(MARKER)
    for (const entry of MEXERICA_TEAM_DATA.filter((e) =>
      [VALUES_COLLECTION, ACTIVITY_COLLECTION].includes(e.collection),
    ))
      expect(entry.exported).toBe(false)
  })
})

describe('network and the rest of the surface', () => {
  test('a host outside the manifest, a plain-http address or an unlisted secret header never reaches fetch', async () => {
    const sent: unknown[] = []
    const ctx = createContext({
      manifest,
      teamId: teamA,
      instanceId: 'sec',
      signal: new AbortController().signal,
      deps: {
        ...deps,
        fetch: async (request) => {
          sent.push(request)

          return { status: 200, headers: {}, body: '' }
        },
      },
    })

    await writeSecret(ns(teamA, 'sec'), manifest, 'NOTES_TOKEN', MARKER)
    for (const url of ['https://evil.example.net/x', 'http://api.example.com/x', 'nonsense'])
      await expect(ctx.http.fetch({ url })).rejects.toMatchObject({ reason: 'not_declared' })
    await expect(
      ctx.secrets.use('NOTES_TOKEN', {
        request: { url: 'https://evil.example.net/x' },
        attach: { header: 'authorization', scheme: 'bearer' },
      }),
    ).rejects.toMatchObject({ reason: 'not_declared' })
    for (const header of ['cookie', 'host', 'x-forwarded-for'])
      await expect(
        ctx.secrets.use('NOTES_TOKEN', {
          request: { url: 'https://api.example.com/x' },
          attach: { header, scheme: 'raw' },
        }),
      ).rejects.toMatchObject({ reason: 'invalid_input' })
    expect(sent).toEqual([])

    await ctx.secrets.use('NOTES_TOKEN', {
      request: { url: 'https://api.example.com/x', headers: { 'X-API-Key': 'plugin-chosen' } },
      attach: { header: 'x-api-key', scheme: 'raw' },
    })
    expect(sent).toHaveLength(1)
    expect(Object.keys((sent[0] as { headers: object }).headers)).toEqual(['x-api-key'])
  })

  test('http.fetch denies everything, and says so in the activity without the address', async () => {
    const ctx = open(teamB, 'net')

    await expect(
      ctx.http.fetch({ url: 'https://api.example.com/private?q=1' }),
    ).rejects.toMatchObject({
      reason: 'network_unavailable',
    })
    const rows = (await pluginActivity.forTeam(teamB)).filter((r) => r.instanceId === 'net')

    expect(rows[0]).toMatchObject({
      operation: 'fetch',
      outcome: 'denied',
      reason: 'network_unavailable',
    })
    expect(JSON.stringify(rows)).not.toContain('example.com')
    expect(rows[0]!.actor).toBe(opaqueActor('user-1'))
    expect(rows[0]!.actor).not.toContain('user-1')
  })

  test('a cancelled signal stops every call; events, tools, jobs and grants stay closed', async () => {
    const controller = new AbortController()
    const ctx = open(teamA, 'main', controller)

    expect(await ctx.grants.check('read', 'notes')).toBe(false)
    expect(() => ctx.jobs.schedule({ id: 'refresh', everySeconds: 60 })).toThrow()
    expect(() => ctx.events.subscribe('acme.notes.changed', async () => {})).toThrow()
    controller.abort()
    await expect(ctx.settings.get()).rejects.toMatchObject({ reason: 'cancelled' })
    await expect(ctx.http.fetch({ url: 'https://api.example.com' })).rejects.toMatchObject({
      reason: 'cancelled',
    })
  })

  test('activity rejects a reason outside the closed list', async () => {
    await expect(
      pluginActivity.record({
        ...ns(),
        operation: 'fetch',
        outcome: 'denied',
        reason: 'https://x.example/leak' as never,
        revision: 1,
      }),
    ).rejects.toBeInstanceOf(RangeError)
  })

  test('team deletion removes values and activity of that team only', async () => {
    const values = MEXERICA_TEAM_DATA.find((e) => e.collection === VALUES_COLLECTION)!
    const act = MEXERICA_TEAM_DATA.find((e) => e.collection === ACTIVITY_COLLECTION)!

    await values.eraseTeam!(teamB)
    await act.eraseTeam!(teamB)
    await act.eraseAccount!('user-1')
    expect(await db().collection(VALUES_COLLECTION).countDocuments({ teamId: teamB })).toBe(0)
    expect(await db().collection(ACTIVITY_COLLECTION).countDocuments({ teamId: teamB })).toBe(0)
    expect(
      await db()
        .collection(ACTIVITY_COLLECTION)
        .countDocuments({ teamId: teamA, actor: opaqueActor('user-1') }),
    ).toBe(0)
    expect(
      await db().collection(VALUES_COLLECTION).countDocuments({ teamId: teamA }),
    ).toBeGreaterThan(0)
  })
})
