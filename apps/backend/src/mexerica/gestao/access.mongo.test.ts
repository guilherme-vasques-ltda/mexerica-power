import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'
import { userSessions } from '@/lib/identity/sessions'

import { accessOf } from './access'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const NOW = new Date('2099-03-20T12:00:00Z')
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000)
const person = new ObjectId().toHexString()
const team = new ObjectId().toHexString()

describe.skipIf(!mongoEnabled)('sessions and computers', () => {
  beforeAll(async () => {
    await connectDb()
    await userSessions().insertMany([
      {
        _id: new ObjectId(),
        secretHash: `hash-${tag}`,
        userId: person,
        createdAt: ago(5),
        lastUsedAt: ago(1),
        expiresAt: ago(-20),
        ip: '203.0.113.9',
        city: 'Curitiba',
        country: 'BR',
        client: 'mexerica-desktop/0.168.0',
        userAgent: `ua-${tag}`,
      },
      {
        _id: new ObjectId(),
        secretHash: `old-${tag}`,
        userId: person,
        createdAt: ago(40),
        lastUsedAt: ago(35),
        expiresAt: ago(10),
      },
    ])
    await agentDevices().insertMany([
      {
        userId: person,
        deviceId: `d1-${tag}`,
        label: `MacBook de Ana ${tag}`,
        platform: 'darwin',
        model: 'MacBook Pro',
        allowLocalExec: false,
        lastSeenAt: ago(1),
        createdAt: ago(30),
        updatedAt: ago(1),
        access: [{ teamId: team, everyone: true, userIds: [], managerIds: [] }],
      },
      {
        userId: `other-${tag}`,
        deviceId: `d2-${tag}`,
        label: 'Box',
        platform: 'linux',
        allowLocalExec: true,
        box: { provider: 'k8s', teamId: team },
        createdAt: ago(3),
        updatedAt: ago(3),
      },
    ] as never)
  })

  afterAll(async () => {
    await userSessions().deleteMany({ userId: person })
    await agentDevices().deleteMany({ deviceId: { $regex: tag } } as never)
    await closeDb()
  })

  test("an account's open sessions and computers, without address, city, secret or names", async () => {
    const result = await accessOf({ kind: 'account', id: person }, NOW)
    const text = JSON.stringify(result)

    expect(result.sessions).toEqual([
      expect.objectContaining({
        client: 'mexerica-desktop/0.168.0',
        country: 'BR',
        lastUsedAt: ago(1).toISOString(),
      }),
    ])
    expect(result.computers).toEqual([
      expect.objectContaining({
        kind: 'computer',
        platform: 'darwin',
        model: 'MacBook Pro',
        lastSeenAt: ago(1).toISOString(),
      }),
    ])
    for (const hidden of ['203.0.113.9', 'Curitiba', `hash-${tag}`, `ua-${tag}`, 'MacBook de Ana'])
      expect(text).not.toContain(hidden)
  })

  test("a team's computers include the ones shared with it and its Boxes; no sessions", async () => {
    const result = await accessOf({ kind: 'team', id: team }, NOW)

    expect(result.sessions).toBeNull()
    expect(result.computers.map((c) => [c.kind, c.lastSeenAt])).toEqual([
      ['computer', ago(1).toISOString()],
      ['box', null],
    ])
  })
})
