import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { createUserSession } from '@/lib/identity/sessions'
import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { bergaRouteGuard } from '@/mexerica/berga/guard'
import { LEGAL_PRIVACY_VERSION, LEGAL_TERMS_VERSION } from '@/mexerica/legal-consent/store'
import { requireAuthOrDeviceCredential } from '@/routes/agent/router'

import { createDeviceAppsRoutes } from './routes'

import type { Db, Document, Filter } from 'mongodb'
import type { AuthVariables } from '@/middleware/auth'

const ana = new ObjectId('000000000000000000000001')
const bia = new ObjectId('000000000000000000000002')
const team = new ObjectId('000000000000000000000003')
const sessionDate = new Date(Date.now() - 120_000)
const rows = [
  { userId: String(ana), deviceId: 'here', label: 'Here', platform: 'darwin' },
  { userId: String(ana), deviceId: 'away', label: 'Away', platform: 'linux' },
  { userId: String(ana), deviceId: 'pc', label: 'PC', platform: 'win32' },
  { userId: String(ana), deviceId: 'box', platform: 'linux', box: {} },
  { userId: String(ana), deviceId: 'phone', platform: 'ios' },
  {
    userId: String(bia),
    deviceId: 'shared',
    label: 'Shared',
    platform: 'linux',
    access: [{ teamId: String(team) }],
  },
  { userId: String(bia), deviceId: 'team-box', platform: 'linux', box: { teamId: String(team) } },
]
const dbCalls: string[] = []
const presenceCalls: string[][] = []
const findQueries: { filter: Document; projection: Document }[] = []
const authWrites: Document[] = []
const sessions: Document[] = []
let members = [ana, bia]
const scope = globalThis as Record<symbol, unknown>
const presenceKey = Symbol.for('nuphos.localRuntime.presence')
let previousPresence: unknown

beforeEach(() => {
  previousPresence = scope[presenceKey]
  delete scope[presenceKey]
})
afterEach(() => {
  if (previousPresence === undefined) delete scope[presenceKey]
  else scope[presenceKey] = previousPresence
})

useDb({
  db: () =>
    ({
      collection: (name: string) => {
        const collection: Record<string, unknown> = {
          findOne: async (filter: Document) => {
            dbCalls.push(`${name}.findOne`)
            if (name === 'user_sessions')
              return sessions.find((row) => row.secretHash === filter.secretHash) ?? null
            if (name === 'users') {
              const user = [ana, bia].find((id) => id.equals(filter._id))

              return user
                ? {
                    _id: user,
                    email: 'fixture@example.test',
                    createdAt: sessionDate,
                    legalConsent: {
                      terms: { version: LEGAL_TERMS_VERSION, accepted: true },
                      privacy: { version: LEGAL_PRIVACY_VERSION, accepted: true },
                    },
                  }
                : null
            }
            if (name === 'teams' && team.equals(filter._id)) {
              const wanted = filter.members.$elemMatch.userId as ObjectId

              return members.some((id) => id.equals(wanted))
                ? {
                    _id: team,
                    ownerID: ana,
                    createdAt: sessionDate,
                    members: members.map((userId) => ({ userId, role: 'member' })),
                  }
                : null
            }
            throw new Error(`Unexpected read: ${name}`)
          },
        }

        if (name === 'user_sessions') {
          collection.insertOne = async (row: Document) => {
            sessions.push(row)
          }
          collection.updateOne = async (filter: Filter<Document>, update: Document) => {
            dbCalls.push('user_sessions.updateOne')
            authWrites.push(update)
            const session = sessions.find((row) => row._id.equals(filter._id))

            Object.assign(session ?? {}, update.$set)
          }
        }
        if (name === 'agent_devices') {
          collection.find = (filter: Document, { projection }: { projection: Document }) => {
            dbCalls.push('agent_devices.find')
            findQueries.push({ filter, projection })

            return {
              toArray: async () =>
                rows
                  .filter(
                    (row) =>
                      row.userId === filter.userId &&
                      (!row.box || filter.box?.$exists !== false) &&
                      filter.platform?.$in.includes(row.platform),
                  )
                  .map(({ deviceId, label }) => ({ deviceId, label })),
            }
          }
        }

        return new Proxy(collection, {
          get(target, key) {
            if (!(key in target))
              throw new Error(`Unexpected database operation: ${name}.${String(key)}`)

            return Reflect.get(target, key)
          },
        })
      },
    }) as unknown as Db,
})
useRedis({
  redisEnabled: () => true,
  withRedis: (op) =>
    op({
      mget: async (keys: string[]) => {
        presenceCalls.push(keys)

        return keys.map((key) =>
          key.endsWith(':away') ? null : '{"seenAt":1,"metrics":{"unused":true}}',
        )
      },
    } as Parameters<typeof op>[0]),
})

test('authenticated refresh reads only own computer registrations and presence; revoked teams read neither', async () => {
  const unexpectedFetch = () => {
    throw new Error('Unexpected outbound request')
  }
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(unexpectedFetch, { preconnect: unexpectedFetch }),
  )

  try {
    await verifyPersonalList()
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})

async function verifyPersonalList() {
  const token = await createUserSession(String(ana))
  const otherToken = await createUserSession(String(bia))
  const session = sessions[0]

  if (!session) throw new Error('Missing fixture session')
  session.lastUsedAt = sessionDate
  const app = new Hono<{ Variables: AuthVariables }>()

  app.onError(errorHandler)
  app.use('*', requireAuthOrDeviceCredential())
  app.use('*', bergaRouteGuard())
  app.route('/agent', createDeviceAppsRoutes({ settings: () => ({ enabled: true }) }))
  const path = `/agent/mexerica-device-apps/personal-computers?teamId=${team}`
  const get = (authorization = token, route = path) =>
    app.request(route, {
      headers: { Authorization: `Bearer ${authorization}`, 'x-mexerica-legal-consent': '1' },
    })
  const open = await get()

  expect(open.status).toBe(200)
  expect(open.headers.get('Cache-Control')).toBe('no-store')
  expect(await open.json()).toEqual({
    computers: [
      { deviceId: 'here', label: 'Here', online: true },
      { deviceId: 'away', label: 'Away', online: false },
      { deviceId: 'pc', label: 'PC', online: true },
    ],
  })
  expect(dbCalls).toEqual([
    'user_sessions.findOne',
    'user_sessions.updateOne',
    'users.findOne',
    'users.findOne',
    'teams.findOne',
    'agent_devices.find',
  ])
  expect(authWrites).toEqual([
    { $set: { lastUsedAt: expect.any(Date), expiresAt: expect.any(Date) } },
  ])
  expect(findQueries).toEqual([
    {
      filter: {
        userId: String(ana),
        box: { $exists: false },
        platform: { $in: ['darwin', 'linux', 'win32'] },
      },
      projection: { _id: 0, deviceId: 1, label: 1 },
    },
  ])
  expect(presenceCalls).toEqual([
    ['here', 'away', 'pc'].map((id) => `agent:device:runtime:presence:${ana}:${id}`),
  ])

  rows.splice(1, 1)
  dbCalls.length = 0
  expect(await (await get()).json()).toEqual({
    computers: [
      { deviceId: 'here', label: 'Here', online: true },
      { deviceId: 'pc', label: 'PC', online: true },
    ],
  })
  expect(dbCalls).toEqual([
    'user_sessions.findOne',
    'users.findOne',
    'users.findOne',
    'teams.findOne',
    'agent_devices.find',
  ])
  const sameTeam = await get(otherToken)

  expect(sameTeam.status).toBe(200)
  expect(await sameTeam.json()).toEqual({
    computers: [{ deviceId: 'shared', label: 'Shared', online: true }],
  })

  members = [bia]
  dbCalls.length = 0
  const denied = await get()

  expect(denied.status).toBe(403)
  expect(dbCalls).toEqual([
    'user_sessions.findOne',
    'users.findOne',
    'users.findOne',
    'teams.findOne',
  ])
  expect(presenceCalls).toHaveLength(3)
  expect(authWrites).toHaveLength(1)
  expect((await get(token, path.replace(String(team), 'bad-team'))).status).toBe(400)
  expect((await app.request(path)).status).toBe(401)
  expect(findQueries).toHaveLength(3)
}
