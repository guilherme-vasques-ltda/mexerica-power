// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { DAY, NOW, ago, col, count, ids, reset, seedTeam, seedUser } from './fixtures'
import { boxesDomain, runtimesDomain } from './machines'
import { ORIGIN_DOMAINS, eraseOriginData } from './run'
import { claimJob, ensureJob, jobs, manifests } from './store'

import type { ObjectId } from 'mongodb'

const none = () => []
const confirmed = ORIGIN_DOMAINS.map((domain) =>
  domain.name === 'team-runtimes'
    ? runtimesDomain(async () => true)
    : domain.name === 'team-boxes'
      ? boxesDomain(
          async (userId, deviceId) =>
            (await col('agent_devices').deleteOne({ userId, deviceId })).deletedCount === 1,
          async () => true,
          async () => true,
        )
      : domain,
)
const erase = (now = NOW) => eraseOriginData(now, confirmed, none)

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

/** The same personal row for each person, keyed as each collection keys a person. */
async function seedPersonal(user: ObjectId, email: string, teamId: ObjectId) {
  const hex = user.toHexString()

  await col('user_sessions').insertOne({ userId: hex, secretHash: hex })
  await col('cli_tokens').insertOne({ userId: hex, kind: 'personal' })
  await col('user_avatars').insertOne({ userId: user, hash: hex })
  for (const name of [
    'mfa_challenges',
    'mcp_oauth_auth_codes',
    'mcp_oauth_refresh_tokens',
    'native_auth_sessions',
  ])
    await col(name).insertOne({ _id: `${name}-${hex}` as never, userId: hex })
  await col('device_logins').insertOne({ approval: { userId: hex, kind: 'personal' } })
  await col('team_invitations').insertOne({ teamId, inviteeEmail: email, inviterId: user })
  await col('user_team_sidebar_favorites').insertOne({ teamId, userId: hex })
  await col('team_home_layouts').insertOne({ teamId, userId: hex })
  await col('agent_instructions').insertOne({ teamId, scope: 'personal', userId: hex })
  await col('agent_memories').insertOne({ scope: 'personal', ownerUserId: hex, teamId: null })
  await col('push_devices').insertOne({ userId: hex, token: hex })
  await col('computer_alert_subscriptions').insertOne({ _id: `c-${hex}` as never, userId: hex })
  await col('vault_items').insertOne({ _id: `v-${hex}` as never, userId: hex })
  await col('vault_devices').insertOne({ _id: `d-${hex}` as never, userId: hex })
}

const PERSONAL: [string, (user: ObjectId) => Record<string, unknown>][] = [
  ['user_sessions', (u) => ({ userId: u.toHexString() })],
  ['cli_tokens', (u) => ({ userId: u.toHexString() })],
  ['user_avatars', (u) => ({ userId: u })],
  ['mfa_challenges', (u) => ({ userId: u.toHexString() })],
  ['mcp_oauth_auth_codes', (u) => ({ userId: u.toHexString() })],
  ['mcp_oauth_refresh_tokens', (u) => ({ userId: u.toHexString() })],
  ['native_auth_sessions', (u) => ({ userId: u.toHexString() })],
  ['device_logins', (u) => ({ 'approval.userId': u.toHexString() })],
  ['team_invitations', (u) => ({ inviterId: u })],
  ['user_team_sidebar_favorites', (u) => ({ userId: u.toHexString() })],
  ['team_home_layouts', (u) => ({ userId: u.toHexString() })],
  ['agent_instructions', (u) => ({ userId: u.toHexString() })],
  ['agent_memories', (u) => ({ ownerUserId: u.toHexString() })],
  ['push_devices', (u) => ({ userId: u.toHexString() })],
  ['computer_alert_subscriptions', (u) => ({ userId: u.toHexString() })],
  ['vault_items', (u) => ({ userId: u.toHexString() })],
  ['vault_devices', (u) => ({ userId: u.toHexString() })],
]

describe.skipIf(!process.env.TEST_MONGODB_URI)('erasing the inherited data of an account', () => {
  beforeAll(async () => {
    await connectDb()
    await reset()
  })
  afterAll(async () => {
    await closeDb()
  })

  test("erases the person's rows and membership, never another person's, then writes the receipt", async () => {
    const email = `${ids().hex}@x.test`
    const user = await seedUser(email)
    const other = await seedUser(`${ids().hex}@x.test`)
    const team = await seedTeam(other, undefined, [user])
    const elsewhere = await seedTeam(other)

    await seedPersonal(user, email, team)
    await seedPersonal(other, `other-${email}`, elsewhere)
    await col('team_home_layouts').insertOne({ teamId: team, userId: null })
    await col('team_invitations').insertOne({
      teamId: team,
      inviteeEmail: 'someone@x.test',
      inviterId: user,
    })
    await col('push_live_activity_sessions').insertOne({
      sessionId: `s-${user.toHexString()}`,
      tokens: [{ userId: user.toHexString() }, { userId: other.toHexString() }],
    })
    await request(user, ago(31))
    await erase()
    const job = await jobs().findOne({ identity: user.toHexString() })

    expect(job?.state).toBe('done')
    expect(job?.receipt?.counts['account-identity']?.user_sessions).toBe(1)
    expect(await manifests().countDocuments({ jobId: job!._id })).toBe(0)
    for (const [name, filter] of PERSONAL) {
      expect([name, await count(name, filter(user))]).toEqual([
        name,
        name === 'team_invitations' ? 1 : 0,
      ])
      expect([name, await count(name, filter(other))]).toEqual([name, 1])
    }
    // The invitation the person sent to someone else is not theirs; the one sent to them goes.
    expect(await count('team_invitations', { inviteeEmail: email })).toBe(0)
    expect(await count('team_home_layouts', { teamId: team, userId: null })).toBe(1)
    const live = await col('push_live_activity_sessions').findOne({
      sessionId: `s-${user.toHexString()}`,
    })

    expect(live?.tokens).toEqual([{ userId: other.toHexString() }])
    const kept = await col('teams').findOne({ _id: team })

    expect(kept?.members).toHaveLength(1)
    expect(await count('users', { _id: user })).toBe(0)
    expect(await count('users', { _id: other })).toBe(1)
    const done = await col('account_deletion_requests').findOne({
      _id: user.toHexString() as never,
    })

    expect([done?.status, done?.email]).toEqual(['completed', ''])
  })

  test('nothing happens before the request is due', async () => {
    const user = await seedUser(`${ids().hex}@x.test`)

    await col('user_sessions').insertOne({ userId: user.toHexString() })
    await request(user, ago(29))
    await erase()
    expect(await jobs().countDocuments({ identity: user.toHexString() })).toBe(0)
    expect(await count('user_sessions', { userId: user.toHexString() })).toBe(1)
  })

  test('an owner with another active member waits for a transfer, still able to sign in', async () => {
    const user = await seedUser(`${ids().hex}@x.test`)
    const member = await seedUser(`${ids().hex}@x.test`)
    const team = await seedTeam(user, undefined, [member])

    await col('user_sessions').insertOne({ userId: user.toHexString() })
    await request(user, ago(31))
    await erase()
    const job = await jobs().findOne({ identity: user.toHexString() })

    expect(job?.hold?.reason).toBe('waiting_transfer')
    expect(await count('user_sessions', { userId: user.toHexString() })).toBe(1)
    expect((await col('teams').findOne({ _id: team }))?.deletedAt).toBeUndefined()
  })

  test("a team owned alone is marked deleted and the account waits for that team's erasure", async () => {
    const user = await seedUser(`${ids().hex}@x.test`)
    const team = await seedTeam(user)

    await col('boards').insertOne({ teamId: team.toHexString() })
    await request(user, ago(31))
    await erase()
    const job = await jobs().findOne({ identity: user.toHexString() })
    const marked = await col('teams').findOne({ _id: team })

    expect(marked?.deletedAt).toEqual(NOW)
    expect(job?.children).toEqual([`team:${team.toHexString()}:${String(NOW.getTime())}`])
    expect(job?.hold?.reason).toBe('waiting_children')
    expect(await count('users', { _id: user })).toBe(1)
    // Thirty-one days on, the team goes, then the account.
    const later = new Date(NOW.getTime() + 31 * DAY)

    await erase(later)
    await erase(new Date(later.getTime() + 2 * DAY))
    expect(await count('boards', { teamId: team.toHexString() })).toBe(0)
    expect(await count('teams', { _id: team })).toBe(0)
    expect((await jobs().findOne({ _id: job!._id }))?.state).toBe('done')
    expect(await count('users', { _id: user })).toBe(0)
  })

  test('a deleted team with confirmed runtimes and Boxes gets its receipt last', async () => {
    const owner = ids()
    const team = await seedTeam(owner.oid, ago(31))
    const hex = team.toHexString()

    await col('claude_code_runtimes').insertOne({
      _id: `rt-${hex}` as never,
      teamId: hex,
      url: 'u',
    })
    await col('agent_runtime_quota_samples').insertOne({ runtimeId: `rt-${hex}` })
    await col('agent_devices').insertOne({
      userId: owner.hex,
      deviceId: `b-${hex}`,
      box: { teamId: hex },
    })
    await erase()
    const job = await jobs().findOne({ identity: hex })

    expect(job?.state).toBe('done')
    expect(job?.receipt?.counts['team-runtimes']?.claude_code_runtimes).toBe(1)
    for (const name of ['claude_code_runtimes', 'agent_devices', 'teams'])
      expect([name, await count(name, name === 'teams' ? { _id: team } : {})]).toEqual([
        name,
        name === 'teams' ? 0 : await count(name),
      ])
    expect(await count('claude_code_runtimes', { teamId: hex })).toBe(0)
    expect(await count('agent_runtime_quota_samples', { runtimeId: `rt-${hex}` })).toBe(0)
    expect(await count('agent_devices', { 'box.teamId': hex })).toBe(0)
    // A domain added after the receipt reopens the job for it.
    await jobs().updateOne({ _id: job!._id }, { $set: { covered: ['team-identity'] } })
    await erase()
    expect((await jobs().findOne({ _id: job!._id }))?.state).toBe('done')
  })

  test('a lease is held by one run until it expires', async () => {
    const user = ids()

    await ensureJob('account', user.hex, ago(40), NOW)
    const id = `account:${user.hex}:${String(ago(40).getTime())}`

    expect(await claimJob(id, NOW)).toBeString()
    expect(await claimJob(id, NOW)).toBeNull()
    expect(await claimJob(id, new Date(NOW.getTime() + 11 * 60 * 1000))).toBeString()
    await jobs().deleteOne({ _id: id })
  })
})
