// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
// A Box deleted with its team keeps the key it had when it went, even one given after the team's
// Boxes were listed: a revocation OpenRouter refused stays owed until the team's erasure has it
// confirmed (MEP-183).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { deleteTeamBoxes } from '@/lib/agent/devices/box-delete'
import { listTeamBoxes } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'

import { runJob } from './executor'
import { NOW, ago, col, count, ids, reset, seedTeam } from './fixtures'
import { boxesDomain } from './machines'
import { teamParent } from './parents'
import { ensureJob, jobId } from './store'

const OWED = 'mexerica_box_orphan_keys'
const savedFetch = globalThis.fetch

if (process.env.TEST_MONGODB_URI) {
  describe('erasure owed keys', () => {
    beforeAll(async () => {
      await connectDb()
    })
    beforeEach(async () => {
      await reset()
      await col(OWED).deleteMany({})
      await col('mexerica_box_departures').deleteMany({})
    })
    afterEach(() => {
      globalThis.fetch = savedFetch
      delete config.box.openRouterManagementKey
    })
    afterAll(async () => {
      await closeDb()
    })

    test("a team's Box given a key after it was listed keeps that key owed until it is revoked", async () => {
      const owner = ids()
      const team = (await seedTeam(owner.oid, ago(40))).toHexString()
      const device = { userId: owner.hex, deviceId: `b-${team}` }
      const deletes: string[] = []
      let confirms = false
      const revoked: string[] = []
      const boxes = boxesDomain(
        async () => true,
        async (hash: string) => {
          revoked.push(hash)

          return confirms
        },
        async () => true,
      )
      const plan = { domains: [boxes], parent: teamParent, pending: [] }
      const id = jobId('team', team, ago(40))

      config.box.openRouterManagementKey = 'mgmt'
      // OpenRouter refuses the revocation the deletion asks for.
      globalThis.fetch = Object.assign(
        (input: string | URL | Request) => {
          deletes.push(
            String(input instanceof Request ? input.url : input)
              .split('/')
              .pop()!,
          )

          return Promise.resolve(new Response('', { status: 500 }))
        },
        { preconnect: savedFetch.preconnect },
      )
      await col('agent_devices').insertOne({
        ...device,
        box: { provider: 'instabox', teamId: team },
      })
      const listed = await listTeamBoxes(team)

      // The key lands between the listing and the deletion.
      await col('agent_devices').updateOne(device, { $set: { 'box.openRouterKeyHash': 'h-late' } })
      await deleteTeamBoxes(team, listed)
      expect(deletes).toEqual(['h-late'])
      expect(await count('agent_devices', device)).toBe(0)
      expect(await count(OWED, { _id: 'h-late', teamId: team, ...device })).toBe(1)

      await ensureJob('team', team, ago(40), NOW)
      expect((await runJob(id, plan, NOW)).reason).toBe('waiting_provider')
      expect(await count(OWED, { _id: 'h-late' })).toBe(1)
      confirms = true
      expect((await runJob(id, plan, NOW)).state).toBe('done')
      expect(revoked).toEqual(['h-late', 'h-late'])
      expect(await count(OWED)).toBe(0)
    })
  })
}
