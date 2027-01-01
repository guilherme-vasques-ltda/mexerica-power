import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { MEXERICA_TEAM_DATA } from '@/mexerica/team-data/registry'

import {
  cloudNotifyMe,
  notifyAvailableCloudMachines,
  removeCloudNotifyMe,
  requestCloudNotifyMe,
} from './notify-me'

import type { SendEmailInput } from '@/lib/email'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const now = new Date('2099-06-01T12:00:00Z')

describe.skipIf(!enabled)('cloud machine availability notices', () => {
  const accountId = new ObjectId()
  const userId = accountId.toHexString()
  const teamId = new ObjectId().toHexString()
  const emails: SendEmailInput[] = []

  beforeAll(async () => {
    await connectDb()
    await teams().insertOne({
      _id: new ObjectId(teamId),
      ownerID: accountId,
      name: 'Fixture team',
      avatarUrl: '',
      contactEmails: [],
      members: [{ userId: accountId, role: 'ADMINISTRATOR', joinedAt: now }],
      createdAt: now,
      updatedAt: now,
    })
    await users().insertOne({
      _id: accountId,
      email: 'buyer@example.test',
      name: 'Test buyer',
      username: userId,
      avatarURL: '',
      language: 'pt-BR',
      createdAt: now,
      updatedAt: now,
    })
  })

  afterAll(async () => {
    await Promise.all([
      cloudNotifyMe().deleteMany({ userId }),
      users().deleteOne({ _id: accountId }),
      teams().deleteOne({ _id: new ObjectId(teamId) }),
    ])
    await closeDb()
  })

  test('stores one request per person and offer, then emails once when stock is available', async () => {
    expect(await requestCloudNotifyMe(teamId, userId, now)).toEqual({
      subscribed: true,
      created: true,
    })
    expect(await requestCloudNotifyMe(teamId, userId, new Date(now.getTime() + 1))).toEqual({
      subscribed: true,
      created: false,
    })

    const send = async (email: SendEmailInput) => {
      emails.push(email)
    }

    expect(
      await notifyAvailableCloudMachines(now, { available: async () => true, send }),
    ).toMatchObject({ checked: 1, failed: [] })
    await notifyAvailableCloudMachines(new Date(now.getTime() + 1), {
      available: async () => true,
      send,
    })

    expect(emails).toHaveLength(1)
    expect(emails[0]).toMatchObject({
      to: 'buyer@example.test',
      idempotencyKey: expect.any(String),
    })
    expect((await cloudNotifyMe().findOne({ userId }))?.notifiedAt).toEqual(now)
    expect(await requestCloudNotifyMe(teamId, userId, now)).toEqual({
      subscribed: true,
      created: true,
    })
    await notifyAvailableCloudMachines(now, { available: async () => true, send })
    expect(emails).toHaveLength(2)
    expect(emails[1]?.idempotencyKey).not.toBe(emails[0]?.idempotencyKey)
    expect(await removeCloudNotifyMe(userId)).toEqual({ subscribed: false, removed: true })
    expect(await cloudNotifyMe().findOne({ userId })).toBeNull()
  })

  test('concurrent availability passes send once and account erasure removes the request', async () => {
    emails.length = 0
    await requestCloudNotifyMe(teamId, userId, now)
    const send = async (email: SendEmailInput) => {
      emails.push(email)
    }

    await Promise.all([
      notifyAvailableCloudMachines(now, { available: async () => true, send }),
      notifyAvailableCloudMachines(now, { available: async () => true, send }),
    ])

    expect(emails).toHaveLength(1)
    const entry = MEXERICA_TEAM_DATA.find((item) => item.collection === 'mexerica_cloud_notify_me')

    if (!entry?.eraseAccount) throw new Error('Cloud availability requests must support erasure')
    await entry.eraseAccount(userId)
    expect(await cloudNotifyMe().findOne({ userId })).toBeNull()
  })
})
