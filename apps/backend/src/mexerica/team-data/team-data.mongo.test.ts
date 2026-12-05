// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
import { readFileSync } from 'node:fs'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { strFromU8, unzipSync } from 'fflate'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { createTeamForUser } from '@/lib/identity'
import { users } from '@/lib/identity/shared'
import { deleteTeam } from '@/lib/identity/team-removal'
import { exportTeam } from '@/lib/team-migration/export'
import { importTeam } from '@/lib/team-migration/import'
import { validateTeamArchive } from '@/lib/team-migration/validate'

import { composioRevoker } from '../composio-connection-revoke'

import { TEAM_RETENTION_MS, eraseDueMexericaData } from './erasure'
import { MEXERICA_TEAM_DATA } from './registry'

import type { Exclusion } from '@/lib/team-migration/report'

const DAY = 24 * 60 * 60 * 1000
const userId = new ObjectId()
const user = userId.toHexString()
const otherUser = new ObjectId().toHexString()
const otherTeam = new ObjectId().toHexString()
const revoked: string[] = []
const revoker = composioRevoker(
  (accountId) => {
    revoked.push(accountId)

    return Promise.resolve()
  },
  () => Promise.reject(new Error('no Composio in tests')),
)
// The real erasers, with the sign-in revocation pointed at a fake Composio.
const entries = MEXERICA_TEAM_DATA.map((entry) =>
  entry.collection.startsWith('mexerica_composio_connection')
    ? { ...entry, eraseTeam: revoker.removeTeam, eraseAccount: revoker.removeAll }
    : entry,
)
const created: string[] = []
let teamId = ''

const named = (name: string) => db().collection<{ _id: string } & Record<string, unknown>>(name)
const count = (name: string, filter: Record<string, unknown>) =>
  db().collection(name).countDocuments(filter)

async function seed(team: string, owner: string, secret: string) {
  const at = new Date()

  await db()
    .collection('mexerica_composio_connections')
    .insertOne({
      teamId: team,
      userId: owner,
      space: 'personal',
      toolkit: 'notion',
      serviceName: 'Notion',
      composioUserId: `cu-${secret}`,
      composioAccountId: `acct-${secret}`,
      authConfigId: 'ac',
      identity: 'person@example.com',
      status: 'active',
      createdAt: at,
      updatedAt: at,
    })
  await db()
    .collection('mexerica_connection_policies')
    .insertOne({
      teamId: team,
      botId: 'bot',
      connection: 'composio:x',
      mode: 'selected',
      effects: ['read'],
      revision: 1,
      updatedBy: owner,
      updatedAt: at,
    })
  await named('mexerica_connection_names').insertMany([
    { _id: `team:${team}:shared:notion`, revision: 1, nextNumber: 2, entries: [] },
    { _id: `mcp:${team}`, revision: 1, nextNumber: 2, entries: [] },
    { _id: `personal:${owner}:notion`, revision: 1, nextNumber: 2, entries: [] },
  ])
  await named('mexerica_gmail_policy_migrations').insertOne({ _id: `${team}:bot`, at })
  await db().collection('mexerica_ai_gateway_usage').insertOne({
    userId: owner,
    teamId: team,
    plan: 'free',
    route: 'chat',
    status: 200,
    createdAt: at,
  })
  await db().collection('mexerica_composio_action_log').insertOne({
    teamId: team,
    ownerUserId: owner,
    botId: 'bot',
    toolkit: 'notion',
    action: 'read',
    outcome: 'succeeded',
    at,
  })
  await db()
    .collection('mexerica_voice_keys')
    .insertOne({
      userId: new ObjectId(owner),
      provider: 'openai',
      secret: `voice-${secret}`,
      revision: 1,
      last4: '1234',
      status: 'ok',
      updatedAt: at,
      createdAt: at,
    })
  await named('mexerica_gmail_account_owners').insertOne({ _id: owner, revision: 1 })
  await named('mexerica_composio_members').insertOne({ _id: owner, revision: 1 })
}

const teamRows = (team: string) =>
  Promise.all([
    count('mexerica_composio_connections', { teamId: team }),
    count('mexerica_connection_policies', { teamId: team }),
    count('mexerica_connection_names', {
      _id: { $in: [`team:${team}:shared:notion`, `mcp:${team}`] },
    }),
    count('mexerica_gmail_policy_migrations', { _id: `${team}:bot` }),
    count('mexerica_ai_gateway_usage', { teamId: team }),
    count('mexerica_composio_action_log', { teamId: team }),
  ])

const accountRows = (owner: string) =>
  Promise.all([
    count('mexerica_composio_connections', { userId: owner }),
    count('mexerica_connection_names', { _id: `personal:${owner}:notion` }),
    count('mexerica_ai_gateway_usage', { userId: owner }),
    count('mexerica_composio_action_log', { ownerUserId: owner }),
    count('mexerica_voice_keys', { userId: new ObjectId(owner) }),
    count('mexerica_gmail_account_owners', { _id: owner }),
    count('mexerica_composio_members', { _id: owner }),
  ])

describe.skipIf(!process.env.TEST_MONGODB_URI)("a team's Mexerica data", () => {
  beforeAll(async () => {
    await connectDb()
    await users().insertOne({
      _id: userId,
      email: `${user}@example.com`,
      name: 'Owner',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    teamId = (await createTeamForUser(user, 'Source')).id
    created.push(teamId)
    await seed(teamId, user, 'SOURCE-SECRET')
    await seed(otherTeam, otherUser, 'OTHER-SECRET')
  })

  afterAll(async () => {
    const teams = [...created, otherTeam]

    for (const name of MEXERICA_TEAM_DATA.map((entry) => entry.collection))
      await db()
        .collection(name)
        .deleteMany({
          $or: [
            { teamId: { $in: teams } },
            { userId: { $in: [user, otherUser, userId, new ObjectId(otherUser)] } },
            { ownerUserId: { $in: [user, otherUser] } },
            { _id: { $in: [user, otherUser] } },
            { _id: new RegExp(`(${[...teams, user, otherUser].join('|')})`) },
          ],
        } as never)
    await db()
      .collection('teams')
      .deleteMany({ _id: { $in: created.map((id) => new ObjectId(id)) } })
    await db()
      .collection('team_migration_receipts')
      .deleteMany({ teamId: { $in: created.map((id) => new ObjectId(id)) } })
    await db()
      .collection('account_deletion_requests')
      .deleteMany({ _id: user } as never)
    await users().deleteOne({ _id: userId })
    await closeDb()
  })

  test('the ZIP carries no Mexerica secret, and its checklist says what to set up again', async () => {
    const exported = await exportTeam(teamId)
    let bytes: Buffer

    try {
      bytes = readFileSync(exported.path)
    } finally {
      exported.dispose()
    }
    const files = unzipSync(bytes)
    const text = Object.values(files)
      .map((file) => strFromU8(file))
      .join('\n')
    const checklist = JSON.parse(strFromU8(files['not-migrated.json']!)) as Exclusion[]

    expect(text).not.toContain('SOURCE-SECRET')
    expect(text).not.toContain('person@example.com')
    expect(text).not.toContain('OTHER-SECRET')
    expect(checklist.filter((line) => line.category.startsWith('mexerica:'))).toEqual([
      expect.objectContaining({ category: 'mexerica:plugins-connection', label: 'Notion' }),
      expect.objectContaining({ category: 'mexerica:connection-permissions' }),
      expect.objectContaining({ category: 'mexerica:voice-keys' }),
    ])
    expect(text).not.toMatch(/composio/i)

    // Import: a new team, nothing of Mexerica's copied, the checklist kept with the team.
    const archive = await validateTeamArchive(bytes)

    try {
      const { team } = await importTeam(archive, user, user)

      created.push(team.id)
      expect(await teamRows(team.id)).toEqual([0, 0, 0, 0, 0, 0])
      const receipt = await db()
        .collection<{ reconnect: Exclusion[][] }>('team_migration_receipts')
        .findOne({ teamId: new ObjectId(team.id) })

      expect(receipt?.reconnect.flat().map((line) => line.category)).toEqual(
        expect.arrayContaining([
          'mexerica:plugins-connection',
          'mexerica:connection-permissions',
          'mexerica:voice-keys',
        ]),
      )
    } finally {
      archive.dispose()
    }
  })

  test("a deleted team's data stays 30 days, then goes, and no other team's", async () => {
    expect(await deleteTeam(teamId, user)).toBe('deleted')
    const now = Date.now()

    expect(await eraseDueMexericaData(new Date(now + TEAM_RETENTION_MS - DAY), entries)).toEqual({
      teams: 0,
      accounts: 0,
      failed: 0,
    })
    expect(await teamRows(teamId)).toEqual([1, 1, 2, 1, 1, 1])

    const erased = await eraseDueMexericaData(new Date(now + TEAM_RETENTION_MS + DAY), entries)

    expect(erased.failed).toBe(0)
    expect(erased.teams).toBeGreaterThanOrEqual(1)
    expect(await teamRows(teamId)).toEqual([0, 0, 0, 0, 0, 0])
    expect(revoked).toEqual(['acct-SOURCE-SECRET'])
    expect(await teamRows(otherTeam)).toEqual([1, 1, 2, 1, 1, 1])
    // The person's own data outside the team stays until their account goes.
    expect(await accountRows(user)).toEqual([0, 1, 0, 0, 1, 1, 1])

    const again = await eraseDueMexericaData(new Date(now + TEAM_RETENTION_MS + DAY), entries)

    expect(again.teams).toBe(0)
  })

  test("a deleted account's data goes when the deletion is due, and no one else's", async () => {
    const now = Date.now()

    await named('account_deletion_requests').insertOne({
      _id: user,
      email: '',
      requestedAt: new Date(now),
      dueAt: new Date(now + TEAM_RETENTION_MS),
      status: 'requested',
      updatedAt: new Date(now),
    })
    await eraseDueMexericaData(new Date(now + DAY), entries)
    expect(await accountRows(user)).toEqual([0, 1, 0, 0, 1, 1, 1])

    const erased = await eraseDueMexericaData(new Date(now + TEAM_RETENTION_MS + DAY), entries)

    expect(erased).toMatchObject({ accounts: 1, failed: 0 })
    expect(await accountRows(user)).toEqual([0, 0, 0, 0, 0, 0, 0])
    expect(await accountRows(otherUser)).toEqual([1, 1, 1, 1, 1, 1, 1])
  })
})
