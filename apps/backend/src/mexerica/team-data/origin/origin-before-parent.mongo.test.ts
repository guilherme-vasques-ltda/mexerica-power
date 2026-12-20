// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set (MEP-204).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { accountOAuthPending, mexericaData, teamOAuthPending } from './before-parent'
import { DAY, ago, col, count, ids, reset, seedTeam, seedUser } from './fixtures'
import { eraseOriginData } from './run'
import { jobs } from './store'
import { accountIdentity } from './account-domains'

import type { TeamDataEntry } from '../registry'
import type { ObjectId } from 'mongodb'

const NOW = new Date('2001-06-01T12:00:00Z')
const none = () => []

const OID_KEYED = [
  'asana_oauth_pending',
  'canva_oauth_pending',
  'cloudflare_oauth_pending',
  'connector_oauth_ready',
  'figma_oauth_pending',
  'gitlab_oauth_pending',
  'jira_oauth_pending',
  'linear_oauth_pending',
  'plaud_oauth_pending',
  'posthog_oauth_pending',
  'sentry_oauth_pending',
  'slack_oauth_pending',
  'supabase_oauth_pending',
  'trello_oauth_pending',
  'vercel_oauth_pending',
]

async function seedPending(team: ObjectId, requester: string) {
  for (const name of OID_KEYED)
    await col(name).insertOne({
      _id: `${name}-${ids().hex}` as never,
      teamId: team,
      requesterUserId: requester,
      expiresAt: new Date('2999-01-01'),
    })
  await col('discord_pending_oauth').insertOne({
    _id: `d-${ids().hex}` as never,
    teamId: team.toHexString().toUpperCase(),
    requesterUserId: requester,
    expiresAt: new Date('2999-01-01'),
  })
  await col('cloudflare_oauth_result').insertOne({
    _id: `r-${ids().hex}` as never,
    teamId: team,
    expiresAt: new Date('2999-01-01'),
  })
}

const left = async (filter: Record<string, unknown>) => {
  let total = 0

  for (const name of [...OID_KEYED, 'discord_pending_oauth', 'cloudflare_oauth_result'])
    total += await count(name, filter)

  return total
}

async function request(user: ObjectId, requestedAt: Date) {
  await col('account_deletion_requests').insertOne({
    _id: user.toHexString() as never,
    email: 'x',
    requestedAt,
    dueAt: new Date(requestedAt.getTime() + 30 * DAY),
    status: 'requested',
    updatedAt: requestedAt,
  })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('what goes before the parent', () => {
  beforeAll(async () => {
    await connectDb()
    await reset()
  })
  afterAll(async () => {
    await closeDb()
  })

  test("a deleted team's pending sign-ins go, in either id form; another team's stay", async () => {
    const owner = ids()
    const team = await seedTeam(owner.oid, ago(31))
    const other = await seedTeam(owner.oid)

    await seedPending(team, owner.hex)
    await seedPending(other, owner.hex)
    await eraseOriginData(NOW, [teamOAuthPending], none)
    expect((await jobs().findOne({ identity: team.toHexString() }))?.state).toBe('done')
    expect(await left({ teamId: team })).toBe(0)
    expect(await count('discord_pending_oauth', { teamId: team.toHexString().toUpperCase() })).toBe(
      0,
    )
    expect(await left({ teamId: other })).toBe(OID_KEYED.length + 1)
    expect(
      await count('discord_pending_oauth', { teamId: other.toHexString().toUpperCase() }),
    ).toBe(1)
    expect(await count('teams', { _id: team })).toBe(0)
  })

  test("the sign-ins a person started go with the account, in any team; another person's stay", async () => {
    const user = await seedUser(`${ids().hex}@x.test`)
    const other = await seedUser(`${ids().hex}@x.test`)
    const team = await seedTeam(other, undefined, [user])

    await seedPending(team, user.toHexString())
    await seedPending(team, other.toHexString())
    await request(user, ago(31))
    await eraseOriginData(NOW, [accountIdentity, accountOAuthPending], none)
    expect((await jobs().findOne({ identity: user.toHexString() }))?.state).toBe('done')
    expect(await left({ requesterUserId: user.toHexString() })).toBe(0)
    expect(await left({ requesterUserId: other.toHexString() })).toBe(OID_KEYED.length + 1)
    // The team's own result row carries no person and stays with the living team.
    expect(await count('cloudflare_oauth_result', { teamId: team })).toBe(2)
    expect(await count('users', { _id: user })).toBe(0)
  })

  test('the account stays until every Mexerica eraser ran clean once after it was disabled', async () => {
    const user = await seedUser(`${ids().hex}@x.test`)
    const calls: { id: string; disabled: boolean }[] = []
    let fail = true
    const entry: TeamDataEntry = {
      collection: 'mexerica_test_rows',
      holds: 'test',
      exported: false,
      why: 'test',
      eraseAccount: async (id) => {
        if (id !== user.toHexString()) return
        const row = await col('users').findOne({ _id: user })

        calls.push({ id, disabled: Boolean(row?.deletedAt) })
        if (fail) throw new Error('down')
      },
    }
    const domains = [accountIdentity, mexericaData('account', [entry])]

    await request(user, ago(31))
    await eraseOriginData(NOW, domains, none)
    const held = await jobs().findOne({ identity: user.toHexString() })

    expect(held?.hold?.reason).toBe('waiting_provider')
    expect(held?.hold?.detail).toBe('account-mexerica-data:mexerica-data')
    expect(await count('users', { _id: user })).toBe(1)
    expect(calls).toEqual([{ id: user.toHexString(), disabled: true }])
    fail = false
    await eraseOriginData(new Date(NOW.getTime() + 2 * 60 * 60 * 1000), domains, none)
    expect((await jobs().findOne({ _id: held!._id }))?.state).toBe('done')
    expect(await count('users', { _id: user })).toBe(0)
    expect(calls.at(-1)).toEqual({ id: user.toHexString(), disabled: true })
  })

  test("a team's Mexerica erasers run with the team row still there, then the team goes", async () => {
    const owner = ids()
    const team = await seedTeam(owner.oid, ago(31))
    const seen: number[] = []
    const entry: TeamDataEntry = {
      collection: 'mexerica_test_rows',
      holds: 'test',
      exported: false,
      why: 'test',
      eraseTeam: async (id) => {
        if (id === team.toHexString()) seen.push(await count('teams', { _id: team }))
      },
    }

    await eraseOriginData(NOW, [mexericaData('team', [entry])], none)
    expect(seen).toEqual([1])
    expect((await jobs().findOne({ identity: team.toHexString() }))?.state).toBe('done')
    expect(await count('teams', { _id: team })).toBe(0)
  })
})
