// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
// A key given while a Box is killed is never lost, and a team the person no longer has is not
// this account's to revoke (MEP-183).
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { accountTeams } from './account-teams'
import { runJob } from './executor'
import { DAY, NOW, ago, col, count, ids, reset, seedTeam, seedUser } from './fixtures'
import { boxesDomain } from './machines'
import { accountParent, teamParent } from './parents'
import { ensureJob, jobId, jobs } from './store'

const COLLECTIONS = [
  'mexerica_box_departures',
  'mexerica_composio_connections',
  'mexerica_composio_connection_pending',
  'mexerica_composio_revocations',
]

if (process.env.TEST_MONGODB_URI) {
  describe('erasure departures', () => {
    beforeAll(async () => {
      await connectDb()
    })
    beforeEach(async () => {
      await reset()
      for (const name of COLLECTIONS) await col(name).deleteMany({})
    })
    afterAll(async () => {
      await closeDb()
    })

    test('a key given to a Box while it is killed is revoked, by its giver or the erasure', async () => {
      const owner = ids()
      const team = await seedTeam(owner.oid, ago(40))
      const hex = team.toHexString()
      const device = { userId: owner.hex, deviceId: `b-${hex}` }
      const revoked = new Set<string>()
      const given: string[] = []

      await ensureJob('team', hex, ago(40), NOW)
      // As giveBoxOpenRouterKey does: the key lands on the Box's row, or is revoked when it is gone.
      const give = async (hash: string) => {
        given.push(hash)
        const { matchedCount } = await col('agent_devices').updateOne(
          { ...device, box: { $exists: true } },
          { $set: { 'box.openRouterKeyHash': hash } },
        )

        if (!matchedCount) revoked.add(hash)
      }
      const boxes = boxesDomain(
        // As deleteBox does: the key is read, a key is given while the machine is killed, then
        // the row goes and the key read first is revoked.
        async (userId: string, deviceId: string) => {
          const read = (await col('agent_devices').findOne({ userId, deviceId }))?.box as
            { openRouterKeyHash?: string } | undefined

          await give(`h3-${hex}`)
          await col('agent_devices').deleteOne({ userId, deviceId })
          if (read?.openRouterKeyHash) revoked.add(read.openRouterKeyHash)

          return true
        },
        async (hash: string) => {
          revoked.add(hash)

          return true
        },
        async () => {
          await give(`h2-${hex}`)

          return true
        },
      )

      await col('agent_devices').insertOne({
        ...device,
        box: { provider: 'instabox', teamId: hex, openRouterKeyHash: `h1-${hex}` },
      })
      const outcome = await runJob(
        jobId('team', hex, ago(40)),
        { domains: [boxes], parent: teamParent, pending: [] },
        NOW,
      )

      expect(outcome.state).toBe('done')
      expect(given.length).toBeGreaterThan(0)
      for (const hash of [`h1-${hex}`, ...given]) expect(revoked.has(hash)).toBe(true)
      expect(await count('agent_devices', device)).toBe(0)
    })

    test("a team transferred before the block keeps its new owner's connections", async () => {
      const user = await seedUser(`${ids().hex}@x.test`)
      const hex = user.toHexString()
      const other = ids()
      const team = await seedTeam(user, undefined, [other.oid])
      const requestedAt = ago(80)
      const id = jobId('account', hex, requestedAt)
      const domains = { domains: [accountTeams], parent: accountParent, pending: [] }

      await col('account_deletion_requests').insertOne({
        _id: hex as never,
        email: 'x',
        requestedAt,
        dueAt: new Date(requestedAt.getTime() + 30 * DAY),
        status: 'requested',
        updatedAt: requestedAt,
      })
      await ensureJob('account', hex, requestedAt, NOW)
      expect((await runJob(id, domains, NOW)).reason).toBe('waiting_transfer')
      await col('teams').updateOne({ _id: team }, { $set: { ownerID: other.oid } })
      await col('mexerica_composio_connections').insertOne({
        _id: `conn-${team.toHexString()}` as never,
        teamId: team.toHexString(),
        userId: other.hex,
      })
      await runJob(id, domains, NOW)
      expect((await jobs().findOne({ _id: id }))?.state).toBe('done')
      expect(await count('mexerica_composio_connections', { teamId: team.toHexString() })).toBe(1)
      expect(await count('mexerica_composio_revocations', {})).toBe(0)
      expect((await col('teams').findOne({ _id: team }))?.ownerID).toEqual(other.oid)
    })
  })
}
