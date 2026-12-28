import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'
import { createUserSession, userSessions } from '@/lib/identity/sessions'

import { setupSignInEvents, signInEvents, signInsRecordedSince } from '../sign-in-events/store'

import { listPeople, readPerson } from './people'
import { onlineSignals } from './presence'
import { brasiliaDay, listSignIns } from './sign-ins'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
// 01:30 in UTC is still the evening before in Brasília.
const NOW = new Date('2099-03-20T01:30:00Z')
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000)
const [ana, bruno, carla, gone] = Array.from({ length: 4 }, () => new ObjectId()) as [
  ObjectId,
  ObjectId,
  ObjectId,
  ObjectId,
]
const users = () => db().collection<Record<string, unknown>>('users')
const teams = () => db().collection<Record<string, unknown>>('teams')
const session = (
  userId: ObjectId,
  usedMinutesAgo: number,
  client?: string,
  userAgent?: string,
) => ({
  _id: new ObjectId(),
  secretHash: randomBytes(16).toString('hex'),
  userId: userId.toHexString(),
  createdAt: minutesAgo(60 * 30),
  lastUsedAt: minutesAgo(usedMinutesAgo),
  expiresAt: new Date(NOW.getTime() + 86_400_000),
  ip: '203.0.113.9',
  city: 'Curitiba',
  country: 'BR',
  ...(client ? { client } : {}),
  ...(userAgent ? { userAgent } : {}),
})

describe.skipIf(!mongoEnabled)('people of the management area', () => {
  beforeAll(async () => {
    await connectDb()
    await signInEvents().deleteMany({})
    const person = (_id: ObjectId, name: string, days: number, extra = {}) => ({
      _id,
      email: `${name.toLowerCase()}.${tag}@example.test`,
      name: `${name} ${tag}`,
      username: '',
      avatarURL: '',
      language: 'pt-BR',
      createdAt: minutesAgo(days * 1440),
      updatedAt: NOW,
      ...extra,
    })

    await users().insertMany([
      person(ana, 'Ana', 1),
      person(bruno, 'Bruno', 2),
      person(carla, 'Carla', 3),
      person(gone, 'Gone', 4, { deletedAt: NOW }),
    ])
    await teams().insertOne({
      name: `Loja ${tag}`,
      ownerID: bruno,
      createdAt: NOW,
      members: [
        { userId: ana, role: 'member', joinedAt: NOW },
        { userId: bruno, role: 'ADMINISTRATOR', joinedAt: NOW },
      ],
    })
    await userSessions().insertMany([
      session(ana, 1, 'nuphos-desktop/0.180.0', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'),
      session(ana, 2, 'nuphos-ios/0.79.0'),
      // Open, but not used inside the window: a session, not presence.
      session(bruno, 6, 'nuphos-desktop/0.180.0'),
      // A server left running is not a person in front of an app.
      session(carla, 1, 'nuphos-cli/0.40.0'),
    ])
    await agentDevices().insertMany([
      {
        userId: ana.toHexString(),
        deviceId: `mac-${tag}`,
        label: 'secret name',
        platform: 'darwin',
      },
      {
        userId: ana.toHexString(),
        deviceId: `vps-${tag}`,
        label: 'x',
        platform: 'linux',
        box: { teamId: 't' },
      },
      {
        userId: ana.toHexString(),
        deviceId: `pad-${tag}`,
        label: 'x',
        platform: 'ios',
        model: 'iPad',
      },
    ] as never)
  })

  afterAll(async () => {
    const ids = [ana, bruno, carla, gone]
    const hex = ids.map((id) => id.toHexString())

    await users().deleteMany({ _id: { $in: ids } })
    await teams().deleteMany({ name: `Loja ${tag}` })
    await userSessions().deleteMany({ userId: { $in: hex } })
    await agentDevices().deleteMany({ userId: { $in: hex } })
    await signInEvents().deleteMany({})
    await closeDb()
  })

  test('online is a recent signal, once per person with every app, and expires by itself', async () => {
    const online = await onlineSignals(NOW)

    expect(online.get(ana.toHexString())?.map((s) => [s.app, s.system])).toEqual([
      ['desktop', 'mac'],
      ['ios', 'ios'],
    ])
    expect(online.has(bruno.toHexString())).toBe(false)
    expect(online.has(carla.toHexString())).toBe(false)
    const later = await onlineSignals(new Date(NOW.getTime() + 5 * 60_000))

    expect(later.has(ana.toHexString())).toBe(false)
  })

  test('the list finds by part of a name or address, once per account, team or not', async () => {
    const all = await listPeople({ query: tag, limit: 10 }, NOW)

    expect(all.people.map((p) => p.name.split(' ')[0])).toEqual(['Ana', 'Bruno', 'Carla'])
    expect(all.total).toBe(3)
    expect(all.people[2]).toMatchObject({ lastSignInAt: null, blockedAt: null })
    // The list says no more than it shows.
    for (const field of ['teamCount', 'signInMethods', 'lastUseAt'])
      expect(all.people[0]).not.toHaveProperty(field)
    const online = await listPeople({ query: tag, online: true, limit: 10 }, NOW)

    expect(online.people.map((p) => p.id)).toEqual([ana.toHexString()])
    expect((await listPeople({ query: `carla.${tag}`, limit: 10 }, NOW)).total).toBe(1)
    expect((await listPeople({ query: `.*${tag}.*`, limit: 10 }, NOW)).total).toBe(0)
  })

  test('pages do not repeat or skip anyone', async () => {
    const first = await listPeople({ query: tag, limit: 2 }, NOW)
    const second = await listPeople({ query: tag, limit: 2, cursor: first.nextCursor! }, NOW)

    expect([...first.people, ...second.people].map((p) => p.id)).toEqual(
      [ana, bruno, carla].map((id) => id.toHexString()),
    )
    expect(second.nextCursor).toBeNull()
  })

  test('the record has teams with the role and devices by kind, never their names or an address', async () => {
    const person = await readPerson(ana.toHexString(), NOW)
    const sent = JSON.stringify(person)

    expect(person?.teams).toMatchObject([{ name: `Loja ${tag}`, role: 'member' }])
    expect(person?.devices.map((d) => d.kind).sort()).toEqual(['ipad', 'mac', 'vps'])
    for (const hidden of ['secret name', '203.0.113.9', 'Curitiba'])
      expect(sent).not.toContain(hidden)
    expect(await readPerson(gone.toHexString(), NOW)).toBeNull()
  })

  test('recording begins once, keeps the sessions still open and marks them', async () => {
    expect(await signInsRecordedSince()).toBeNull()
    await setupSignInEvents(NOW, false)
    expect(await signInsRecordedSince()).toBeNull()
    expect(await signInEvents().countDocuments()).toBe(0)
    await setupSignInEvents(NOW, true)
    await setupSignInEvents(new Date(NOW.getTime() + 1000), true)
    expect(await signInsRecordedSince()).toEqual(NOW)
    const mine = await signInEvents().find({ userId: ana.toHexString() }).toArray()

    expect(mine.map((event) => event.source)).toEqual(['session', 'session'])
  })

  test('a sign-in is recorded with no address, and outlives its session', async () => {
    const client = {
      ip: '203.0.113.44',
      city: 'Recife',
      country: 'BR',
      client: 'nuphos-android/1.54.0',
      userAgent: `agent-${tag}`,
    }
    const previous = config.mexericaGestao.peopleEnabled

    try {
      config.mexericaGestao.peopleEnabled = false
      await createUserSession(carla.toHexString(), client)
      expect(await signInEvents().countDocuments({ source: 'recorded' })).toBe(0)
      config.mexericaGestao.peopleEnabled = true
      await createUserSession(carla.toHexString(), client)
    } finally {
      config.mexericaGestao.peopleEnabled = previous
    }
    await userSessions().deleteMany({ userId: carla.toHexString() })
    const event = await signInEvents().findOne({ userId: carla.toHexString(), source: 'recorded' })

    expect(event).toMatchObject({ app: 'android', system: 'android' })
    expect(Object.keys(event!).sort((a, b) => a.localeCompare(b))).toEqual([
      '_id',
      'app',
      'at',
      'expiresAt',
      'source',
      'system',
      'userId',
    ])
  })

  test('a day is a Brasília day, and sign-ins and people are counted apart', async () => {
    await signInEvents().deleteMany({ source: { $exists: true } })
    const event = (userId: ObjectId, at: string) => ({
      _id: new ObjectId(),
      userId: userId.toHexString(),
      at: new Date(at),
      app: 'web' as const,
      system: null,
      source: 'recorded' as const,
      expiresAt: new Date('2099-12-01T00:00:00Z'),
    })

    await signInEvents().insertMany([
      event(ana, '2099-03-19T03:00:00Z'),
      event(ana, '2099-03-20T02:59:59Z'),
      event(bruno, '2099-03-19T15:00:00Z'),
      event(bruno, '2099-03-20T03:00:00Z'),
      event(ana, '2099-03-19T02:59:59Z'),
    ])
    const day = (text: string) => brasiliaDay(text)!
    const one = await listSignIns({ from: day('2099-03-19'), to: day('2099-03-19'), limit: 2 })

    expect([one.signIns, one.people, one.entries.length]).toEqual([3, 2, 2])
    const rest = await listSignIns({
      from: day('2099-03-19'),
      to: day('2099-03-19'),
      limit: 2,
      cursor: one.nextCursor!,
    })

    expect([rest.entries.length, rest.nextCursor]).toEqual([1, null])
    const range = await listSignIns({
      from: day('2099-03-18'),
      to: day('2099-03-20'),
      userId: ana.toHexString(),
      limit: 10,
    })

    expect([range.signIns, range.people]).toEqual([3, 1])
    expect(brasiliaDay('2099-02-30')).toBeNull()
  })
})
