import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { createSpecialistRoutes } from '@/routes/mexerica-specialists'

import { SPECIALISTS_TEAM_DATA } from '../team-data/specialists-data'

import { maintenanceDeps } from './maintenance'

const date = new Date()
const teamId = new ObjectId().toHexString()
const people = [new ObjectId().toHexString(), new ObjectId().toHexString()] as const
const report = {
  scan: 7,
  measured: 1,
  places: 1,
  freeBytes: 1,
  totalBytes: 2,
  items: [{ id: 'npm', verdict: 'again', bytes: 3, idleDays: 9, partial: false }],
  unread: [],
}
let enabled = true
const app = new Hono()
  .route(
    '/mexerica-specialists',
    createSpecialistRoutes({
      ...maintenanceDeps,
      enabled: () => enabled,
      hosts: (userId) =>
        Promise.resolve([{ deviceId: `mac-${userId}`, label: 'Mac', platform: 'macos' }]),
      ask: () => Promise.resolve({ ok: true, data: report }),
    }),
  )
  .onError(errorHandler)
const tokens = new Map<string, string>()

const call = async (userId: string, method: string, path: string, body?: unknown) => {
  const response = await app.request(`/mexerica-specialists${path}?teamId=${teamId}`, {
    method,
    headers: {
      authorization: `Bearer ${tokens.get(userId) ?? ''}`,
      'content-type': 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the Maintenance Bot’s routes', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    for (const person of people) {
      await users().insertOne({
        _id: new ObjectId(person),
        name: 'Example',
        username: person,
        email: `${person}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: date,
        updatedAt: date,
      })
    }
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(people[0]),
      contactEmails: [],
      createdAt: date,
      updatedAt: date,
      members: people.map((person) => ({
        userId: new ObjectId(person),
        role: 'ADMINISTRATOR' as const,
        joinedAt: date,
      })),
    })
    for (const person of people) tokens.set(person, await createUserSession(person))
  })
  afterAll(async () => {
    if (!tokens.size) return
    for (const entry of SPECIALISTS_TEAM_DATA)
      for (const person of people) await entry.eraseAccount?.(person)
    await userSessions().deleteMany({ userId: { $in: [...people] } })
    await users().deleteMany({ _id: { $in: people.map((person) => new ObjectId(person)) } })
    await teams().deleteMany({ _id: new ObjectId(teamId) })
    await closeDb()
  })
  test('a person sees and switches only what is theirs', async () => {
    const [ana, bia] = people

    expect((await call(ana, 'GET', '/capabilities')).body).toEqual({
      maintenance: 1,
      cleanup: 1,
    })
    expect((await call(ana, 'GET', '/maintenance')).body).toEqual({
      on: true,
      runs: [],
      cleanups: [],
    })
    const made = await call(ana, 'POST', '/maintenance/analyses', { deviceId: `mac-${ana}` })

    expect(made).toMatchObject({ status: 201, body: { askedBy: 'person', report } })
    await call(ana, 'POST', '/maintenance/analyses', { deviceId: `mac-${ana}`, scan: 7 })
    expect((await call(ana, 'GET', '/maintenance')).body.runs).toHaveLength(1)
    expect((await call(bia, 'GET', '/maintenance')).body.runs).toEqual([])
    expect(
      (await call(bia, 'POST', '/maintenance/analyses', { deviceId: `mac-${ana}` })).status,
    ).toBe(404)
    const cleanup = { freeBefore: 1, freeAfter: 2, items: [{ id: 'npm', result: 'removed' }] }

    for (const [who, mac, status] of [
      [ana, ana, 201],
      [bia, ana, 404],
    ] as const)
      expect(
        (await call(who, 'POST', '/maintenance/cleanups', { deviceId: `mac-${mac}`, ...cleanup }))
          .status,
      ).toBe(status)
    expect((await call(ana, 'GET', '/maintenance')).body).toMatchObject({
      runs: [{ report }],
      cleanups: [{ device: { label: 'Mac' }, ...cleanup }],
    })
    expect((await call(bia, 'GET', '/maintenance')).body.cleanups).toEqual([])
    await call(ana, 'PUT', '/maintenance', { on: false })
    expect((await call(ana, 'GET', '/maintenance')).body.on).toBe(false)
    expect((await call(bia, 'GET', '/maintenance')).body.on).toBe(true)
    const off = await call(ana, 'POST', '/maintenance/analyses', { deviceId: `mac-${ana}` })

    expect(off.status).toBe(409)
  })
  test('a server with it off answers as an older one', async () => {
    enabled = false
    expect((await call(people[0], 'GET', '/capabilities')).status).toBe(404)
    expect((await call(people[0], 'GET', '/maintenance')).status).toBe(404)
    enabled = true
  })
  test('an erased account leaves nothing', async () => {
    for (const entry of SPECIALISTS_TEAM_DATA) await entry.eraseAccount?.(people[0])
    expect((await call(people[0], 'GET', '/maintenance')).body).toEqual({
      on: true,
      runs: [],
      cleanups: [],
    })
  })
})
