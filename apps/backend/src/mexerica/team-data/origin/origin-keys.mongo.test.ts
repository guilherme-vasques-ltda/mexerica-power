// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
// A Box's key whose revocation OpenRouter refused is owed before the Box's row, its last
// reference, goes; a Box whose debt cannot be written stays for a retry. A key given after the
// team's Boxes were listed is owed too, until the team's erasure has it confirmed (MEP-183).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { deleteBox, deleteTeamBoxes } from '@/lib/agent/devices/box-delete'
import { listTeamBoxes } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'

import { runJob } from './executor'
import { NOW, ago, col, count, ids, reset, seedTeam } from './fixtures'
import { boxesDomain } from './machines'
import { teamParent } from './parents'
import { ensureJob, jobId } from './store'

import type { Document } from 'mongodb'

const OWED = 'mexerica_box_orphan_keys'
const savedFetch = globalThis.fetch

/** OpenRouter refuses every revocation; the hashes asked for are returned. */
function refuseRevocations() {
  const deletes: string[] = []

  config.box.openRouterManagementKey = 'mgmt'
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

  return deletes
}

/** A deleted team with one Box, and its erasure job over team-boxes with `confirms` deciding. */
async function teamBox(confirms: () => boolean) {
  const owner = ids()
  const team = (await seedTeam(owner.oid, ago(40))).toHexString()
  const revoked: string[] = []
  const boxes = boxesDomain(
    async () => true,
    async (hash: string) => {
      revoked.push(hash)

      return confirms()
    },
    async () => true,
  )

  await col('agent_devices').insertOne({
    userId: owner.hex,
    deviceId: `b-${team}`,
    box: { provider: 'instabox', teamId: team },
  })

  return {
    team,
    device: { userId: owner.hex, deviceId: `b-${team}` },
    revoked,
    erase: async () => {
      await ensureJob('team', team, ago(40), NOW)

      return runJob(
        jobId('team', team, ago(40)),
        { domains: [boxes], parent: teamParent, pending: [] },
        NOW,
      )
    },
  }
}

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

    test('a Box whose owed key cannot be written stays, and a retry owes the key', async () => {
      const { team, device, revoked, erase } = await teamBox(() => true)

      refuseRevocations()
      await col('agent_devices').updateOne(device, { $set: { 'box.openRouterKeyHash': 'h-kept' } })
      const listed = await listTeamBoxes(team)

      // Every write of a debt fails while the collection only takes integer ids.
      await db()
        .collection(OWED)
        .drop()
        .catch(() => undefined)
      await db().createCollection(OWED, { validator: { _id: { $type: 'int' } } })
      try {
        await deleteTeamBoxes(team, listed)
        await expect(deleteBox(device.userId, device.deviceId)).rejects.toThrow()
      } finally {
        await db().collection(OWED).drop()
      }
      // The row, the last reference to the key, stays.
      expect(await count('agent_devices', device)).toBe(1)
      expect(await count(OWED)).toBe(0)

      await deleteTeamBoxes(team, listed)
      expect(await count('agent_devices', device)).toBe(0)
      expect(await count(OWED, { _id: 'h-kept', teamId: team, ...device })).toBe(1)
      expect((await erase()).state).toBe('done')
      expect(revoked).toContain('h-kept')
      expect(await count(OWED)).toBe(0)
    })

    test("a refused revocation is owed before the Box's row goes", async () => {
      const { device } = await teamBox(() => true)
      const stream = db().watch<Document, { operationType: string; ns: { coll: string } }>(
        [{ $match: { 'ns.coll': { $in: ['agent_devices', OWED] } } }],
        { maxAwaitTimeMS: 50 },
      )
      const seen: string[] = []
      const owed = `${OWED}:insert`
      const gone = 'agent_devices:delete'

      refuseRevocations()
      await col('agent_devices').updateOne(device, { $set: { 'box.openRouterKeyHash': 'h-order' } })
      try {
        // Opens the stream before the deletion.
        await stream.tryNext()
        await deleteBox(device.userId, device.deviceId)
        for (let i = 0; i < 20 && !(seen.includes(owed) && seen.includes(gone)); i++) {
          const change = await stream.tryNext()

          if (change) seen.push(`${change.ns.coll}:${change.operationType}`)
        }
      } finally {
        await stream.close()
      }
      expect(seen).toContain(gone)
      expect(seen.indexOf(owed)).toBeGreaterThanOrEqual(0)
      expect(seen.indexOf(owed)).toBeLessThan(seen.indexOf(gone))
    })

    test("a team's Box given a key after it was listed keeps that key owed until it is revoked", async () => {
      let confirms = false
      const { team, device, revoked, erase } = await teamBox(() => confirms)
      const deletes = refuseRevocations()
      const listed = await listTeamBoxes(team)

      // The key lands between the listing and the deletion.
      await col('agent_devices').updateOne(device, { $set: { 'box.openRouterKeyHash': 'h-late' } })
      await deleteTeamBoxes(team, listed)
      expect(deletes).toEqual(['h-late'])
      expect(await count('agent_devices', device)).toBe(0)
      expect(await count(OWED, { _id: 'h-late', teamId: team, ...device })).toBe(1)

      expect((await erase()).reason).toBe('waiting_provider')
      expect(await count(OWED, { _id: 'h-late' })).toBe(1)
      confirms = true
      expect((await erase()).state).toBe('done')
      expect(revoked).toEqual(['h-late', 'h-late'])
      expect(await count(OWED)).toBe(0)
    })
  })
}
