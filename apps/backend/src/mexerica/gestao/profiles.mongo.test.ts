import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'

import { accountProfile, teamProfile } from './profiles'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const NOW = new Date('2099-03-20T12:00:00Z')
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000)
const ana = new ObjectId()
const bruno = new ObjectId()
const gone = new ObjectId()
const team = new ObjectId()
const deletedTeam = new ObjectId()
const users = () => db().collection<Record<string, unknown>>('users')
const teams = () => db().collection<Record<string, unknown>>('teams')
const deletions = () =>
  db().collection<{ _id: string } & Record<string, unknown>>('account_deletion_requests')
const base = { avatarURL: '', username: '', language: 'pt-BR', updatedAt: NOW }
const secret = `totp_${tag}`

describe.skipIf(!mongoEnabled)('account and team records', () => {
  beforeAll(async () => {
    await connectDb()
    await users().insertMany([
      {
        ...base,
        _id: ana,
        email: `ana.${tag}@example.com`,
        name: 'Ana Souza',
        createdAt: ago(30),
        mfa: {
          enabledAt: ago(10),
          totp: secret,
          recoveryCodes: [secret],
          passkeys: [{ id: 'k1' }, { id: 'k2' }],
        },
      },
      {
        ...base,
        _id: bruno,
        email: `bruno.${tag}@example.com`,
        name: 'Bruno Lima',
        createdAt: ago(20),
      },
      {
        ...base,
        _id: gone,
        email: `gone.${tag}@example.com`,
        name: 'Gone',
        createdAt: ago(5),
        deletedAt: ago(1),
      },
    ])
    await teams().insertMany([
      {
        _id: team,
        name: `Estúdio ${tag}`,
        createdAt: ago(25),
        ownerID: ana,
        members: [
          { userId: ana, role: 'ADMINISTRATOR', joinedAt: ago(25) },
          { userId: bruno, role: 'member', joinedAt: ago(15) },
          { userId: gone, role: 'member', joinedAt: ago(4) },
          { userId: new ObjectId(), role: 'member', joinedAt: ago(3), deletedAt: ago(2) },
        ],
      },
      {
        _id: deletedTeam,
        name: `Old ${tag}`,
        createdAt: ago(50),
        ownerID: ana,
        deletedAt: ago(1),
        members: [{ userId: ana, role: 'member', joinedAt: ago(50) }],
      },
    ])
    await deletions().insertOne({
      _id: bruno.toHexString(),
      status: 'requested',
      requestedAt: ago(2),
      dueAt: ago(-28),
    })
    await agentConversations().insertOne({
      _id: `conv-${tag}`,
      userId: ana.toHexString(),
      teamId: team.toHexString(),
      lastActiveAt: ago(1),
    } as never)
    await agentDevices().insertOne({
      _id: new ObjectId(),
      userId: ana.toHexString(),
      deviceId: `dev-${tag}`,
      access: [{ teamId: team.toHexString(), everyone: true, userIds: [], managerIds: [] }],
    } as never)
  })

  afterAll(async () => {
    await users().deleteMany({ _id: { $in: [ana, bruno, gone] } })
    await teams().deleteMany({ _id: { $in: [team, deletedTeam] } })
    await deletions().deleteMany({ _id: bruno.toHexString() })
    await agentConversations().deleteMany({ _id: `conv-${tag}` } as never)
    await agentDevices().deleteMany({ deviceId: `dev-${tag}` } as never)
    await closeDb()
  })

  test("an account's record: masked, its teams and roles, its second factor, never a secret", async () => {
    const profile = await accountProfile(ana.toHexString(), NOW)
    const text = JSON.stringify(profile)

    expect(profile).toMatchObject({
      id: ana.toHexString(),
      email: 'a•••@e•••.com',
      name: 'A. S.',
      plan: { kind: 'free', endsAt: null },
      secondFactor: { enabled: true, passkeys: 2 },
      teams: [
        {
          id: team.toHexString(),
          name: `E. ${tag[0]!.toUpperCase()}.`,
          role: 'ADMINISTRATOR',
          joinedAt: ago(25).toISOString(),
        },
      ],
      deletion: null,
      deletionDueAt: null,
    })
    expect(text).not.toContain(tag)
    expect(text).not.toContain('Souza')
    expect(text).not.toContain(secret)
    expect(text).not.toContain('k1')
  })

  test('a deletion asked for shows with its due date; no second factor shows as off', async () => {
    expect(await accountProfile(bruno.toHexString(), NOW)).toMatchObject({
      deletion: 'requested',
      deletionDueAt: ago(-28).toISOString(),
      secondFactor: { enabled: false, passkeys: 0 },
    })
  })

  test('a deleted account, an unknown one or a malformed id has no record', async () => {
    for (const id of [gone.toHexString(), new ObjectId().toHexString(), 'x', '123456789012'])
      expect(await accountProfile(id, NOW)).toBeNull()
  })

  test("a team's record: owner and live members masked, computers and last activity", async () => {
    const profile = await teamProfile(team.toHexString())

    expect(profile).toMatchObject({
      id: team.toHexString(),
      owner: { id: ana.toHexString(), email: 'a•••@e•••.com' },
      computers: 1,
      lastActiveAt: ago(1).toISOString(),
    })
    expect(profile?.members.map((m) => [m.name, m.role])).toEqual([
      ['A. S.', 'ADMINISTRATOR'],
      ['B. L.', 'member'],
    ])
    expect(profile?.name).toBe(`E. ${tag[0]!.toUpperCase()}.`)
    expect(JSON.stringify(profile)).not.toContain('example.com')
    expect(JSON.stringify(profile)).not.toContain('Estúdio')
  })

  test('a deleted team, an unknown one or a malformed id has no record', async () => {
    for (const id of [deletedTeam.toHexString(), new ObjectId().toHexString(), 'nope'])
      expect(await teamProfile(id)).toBeNull()
  })
})
