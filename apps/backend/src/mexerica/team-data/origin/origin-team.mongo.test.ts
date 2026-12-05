// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { DAY, NOW, ago, col, count, ids, reset, seedTeam, seedUser } from './fixtures'
import { boxesDomain, runtimesDomain } from './machines'
import { ORIGIN_DOMAINS, dryRunOriginErasure, eraseOriginData } from './run'
import { jobs } from './store'

import type { ObjectId } from 'mongodb'

const revoked: string[] = []
let boxKilled = true
const fakes = ORIGIN_DOMAINS.map((domain) =>
  domain.name === 'team-runtimes'
    ? runtimesDomain(async (doc) => {
        revoked.push(doc.url)

        return !doc.url.includes('offline')
      })
    : domain.name === 'team-boxes'
      ? boxesDomain(
          async (userId, deviceId) => {
            await col('agent_devices').deleteOne({ userId, deviceId })

            return boxKilled
          },
          async () => true,
          async () => boxKilled,
        )
      : domain,
)

/** One row for the team, one for another team, one for another person in another team. */
async function seedRows(team: ObjectId, other: ObjectId, person: string, stranger: string) {
  const rows = (teamId: ObjectId, userId: string) => {
    const hex = teamId.toHexString()

    return {
      team_invitations: { teamId, inviteeEmail: `${userId}@x.test`, inviterId: teamId },
      user_team_sidebar_favorites: { teamId, userId },
      team_home_layouts: { teamId, userId },
      device_logins: { approval: { userId, teamId: hex.toUpperCase() } },
      boards: { teamId: hex },
      board_folders: { teamId: hex },
      architecture_diagrams: { teamId },
      designs: { teamId },
      team_mcp_servers: { teamId: hex },
      agent_instructions: { teamId, scope: 'team', userId: null },
      agent_memories: { teamId: hex, scope: 'team', ownerUserId: null },
      agent_team_memories: { teamId: hex },
      agent_team_memory_proposals: { teamId: hex, userId },
      memory_runtime_scores: { teamId: hex, provider: 'test', lineage: userId },
      agent_todos: { teamId: hex, userId },
      agent_task_reports: { teamId: hex, userId },
      runtime_auth_refusals: { teamId: hex },
      runtime_image_change_events: { teamId: hex },
      push_live_activity_sessions: { teamId: hex, sessionId: `s-${hex}`, tokens: [] },
      box_usage_samples: { teamId: hex },
      team_runtime_fallbacks: { teamId },
    }
  }

  for (const [teamId, userId] of [
    [team, person],
    [other, person],
    [other, stranger],
  ] as const)
    for (const [name, row] of Object.entries(rows(teamId, userId))) await col(name).insertOne(row)

  return Object.keys(rows(team, person))
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'erasing the inherited data of a deleted team',
  () => {
    beforeAll(async () => {
      await connectDb()
      await reset()
    })
    afterAll(async () => {
      await closeDb()
    })

    test('nothing happens before the 30 days, and a dry run only counts', async () => {
      const owner = await seedUser(`${ids().hex}@x.test`)
      const young = await seedTeam(owner, new Date(NOW.getTime() - 30 * DAY + 1000))
      const due = await seedTeam(owner, ago(31))

      await col('boards').insertMany([
        { teamId: young.toHexString() },
        { teamId: due.toHexString() },
      ])
      const report = await dryRunOriginErasure(NOW, fakes)
      const mine = report.find((row) => row.job.includes(due.toHexString()))

      expect(mine?.counts['team-content']?.boards).toBe(1)
      expect(report.some((row) => row.job.includes(young.toHexString()))).toBe(false)
      expect(await jobs().countDocuments({ identity: due.toHexString() })).toBe(0)
      await eraseOriginData(NOW, fakes)
      expect(await count('boards', { teamId: young.toHexString() })).toBe(1)
      expect(await count('teams', { _id: young })).toBe(1)
    })

    test("erases the team's rows, never another team's or another person's", async () => {
      const person = ids()
      const stranger = ids()
      const team = await seedTeam(person.oid, ago(31))
      const other = await seedTeam(stranger.oid)
      const names = await seedRows(team, other, person.hex, stranger.hex)

      await col('push_devices').insertOne({
        userId: person.hex,
        liveActivityPending: [
          { teamId: team.toHexString(), sessionId: 'a', title: 't' },
          { teamId: other.toHexString(), sessionId: 'b', title: 't' },
        ],
      })
      await col('cli_tokens').insertMany([
        { userId: person.hex, teamId: team.toHexString(), kind: 'agent' },
        { userId: person.hex, teamId: other.toHexString(), kind: 'agent' },
      ])
      await eraseOriginData(NOW, fakes)
      for (const name of names) {
        const teamField = (id: ObjectId) =>
          name === 'device_logins'
            ? { 'approval.teamId': id.toHexString().toUpperCase() }
            : { teamId: { $in: [id, id.toHexString()] } }

        expect([name, await count(name, teamField(team))]).toEqual([name, 0])
        expect([name, await count(name, teamField(other))]).toEqual([name, 2])
      }
      const device = await col('push_devices').findOne({ userId: person.hex })

      expect(device?.liveActivityPending).toEqual([
        { teamId: other.toHexString(), sessionId: 'b', title: 't' },
      ])
      expect(await count('cli_tokens', { userId: person.hex })).toBe(1)
      // Domains still pending hold the team row and the receipt.
      expect(await count('teams', { _id: team })).toBe(1)
      const job = await jobs().findOne({ identity: team.toHexString() })

      expect(job?.state).toBe('parents')
      expect(job?.hold?.reason).toBe('pending_domains')
      expect(job?.receipt).toBeUndefined()
    })

    test('a runtime goes only after its revocation is confirmed', async () => {
      const owner = ids()
      const team = await seedTeam(owner.oid, ago(40))
      const hex = team.toHexString()

      await col('claude_code_runtimes').insertMany([
        {
          _id: `rt-ok-${hex}` as never,
          teamId: hex,
          url: 'https://ok.test',
          createdByUserId: owner.hex,
        },
        {
          _id: `rt-off-${hex}` as never,
          teamId: hex,
          url: 'https://offline.test',
          createdByUserId: owner.hex,
        },
      ])
      await col('agent_runtime_quota_samples').insertOne({ runtimeId: `rt-ok-${hex}` })
      await eraseOriginData(NOW, fakes)
      const job = await jobs().findOne({ identity: hex })

      expect(job?.state).toBe('external')
      expect(job?.hold?.reason).toBe('waiting_provider')
      expect(await count('claude_code_runtimes', { teamId: hex })).toBe(2)
      expect(await count('agent_runtime_quota_samples', { runtimeId: `rt-ok-${hex}` })).toBe(1)
      expect(revoked).toContain('https://offline.test')
    })

    test("a Box goes only when the kill is confirmed, and another team's Box stays", async () => {
      const owner = ids()
      const team = await seedTeam(owner.oid, ago(40))
      const other = await seedTeam(owner.oid)

      await col('agent_devices').insertMany([
        {
          userId: owner.hex,
          deviceId: `box-${team.toHexString()}`,
          box: { teamId: team.toHexString() },
        },
        {
          userId: owner.hex,
          deviceId: `box-${other.toHexString()}`,
          box: { teamId: other.toHexString() },
        },
      ])
      boxKilled = false
      await eraseOriginData(NOW, fakes)
      boxKilled = true
      const job = await jobs().findOne({ identity: team.toHexString() })

      expect(job?.hold?.reason).toBe('waiting_provider')
      expect(await count('agent_devices', { 'box.teamId': other.toHexString() })).toBe(1)
      // The row is gone, its references are not: the retry asks the provider again.
      expect(await count('mexerica_box_departures', { teamId: team.toHexString() })).toBe(1)
      boxKilled = false
      await jobs().updateOne({ _id: job!._id }, { $set: { 'hold.until': NOW } })
      await eraseOriginData(NOW, fakes)
      boxKilled = true
      expect((await jobs().findOne({ _id: job!._id }))?.state).toBe('external')
      await jobs().updateOne({ _id: job!._id }, { $set: { 'hold.until': NOW } })
      await eraseOriginData(NOW, fakes)
      expect((await jobs().findOne({ _id: job!._id }))?.state).not.toBe('external')
      expect(await count('mexerica_box_departures', { teamId: team.toHexString() })).toBe(0)
    })

    test('a team restored and deleted again is a new generation; the old job stops', async () => {
      const owner = ids()
      const team = await seedTeam(owner.oid, ago(45))

      await eraseOriginData(NOW, fakes)
      await col('teams').updateOne({ _id: team }, { $set: { deletedAt: ago(1) } })
      await jobs().updateMany({ identity: team.toHexString() }, { $unset: { hold: '' } })
      await col('boards').insertOne({ teamId: team.toHexString() })
      await eraseOriginData(NOW, fakes)
      const old = await jobs().findOne({ identity: team.toHexString() })

      expect(old?.state).toBe('superseded')
      expect(await count('boards', { teamId: team.toHexString() })).toBe(1)
    })
  },
)
