// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
// A Box leaves under the fence, a key given or owed afterwards is revoked, the tunnel close is
// repeated, and a team the person no longer has is not this account's to revoke (MEP-183).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { giveBoxOpenRouterKey } from '@/lib/agent/devices/box-openrouter'
import { closeDb, connectDb } from '@/lib/db'

import { accountTeams } from './account-teams'
import { runJob } from './executor'
import { DAY, NOW, ago, col, count, ids, reset, seedTeam, seedUser } from './fixtures'
import { boxesDomain } from './machines'
import { accountParent, teamParent } from './parents'
import { stepsDomain } from './steps'
import { ensureJob, jobId, jobs } from './store'

import type { Domain, Parent } from './types'

const savedFetch = globalThis.fetch
const plan = (domains: Domain[], parent: Parent = teamParent) => ({ domains, parent, pending: [] })
const teamBoxesFake = () =>
  boxesDomain(
    async () => true,
    async () => true,
    async () => true,
  )

async function teamJob() {
  const owner = ids()
  const team = await seedTeam(owner.oid, ago(40))

  await ensureJob('team', team.toHexString(), ago(40), NOW)

  return { owner, team, hex: team.toHexString(), id: jobId('team', team.toHexString(), ago(40)) }
}

const COLLECTIONS = [
  'mexerica_box_orphan_keys',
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
    afterEach(() => {
      globalThis.fetch = savedFetch
      delete config.box.openRouterManagementKey
    })
    afterAll(async () => {
      await closeDb()
    })

    test('a key given once its Box left, and refused at OpenRouter, is still revoked', async () => {
      const { owner, hex, id } = await teamJob()
      const device = { userId: owner.hex, deviceId: `b-${hex}` }
      const revoked = new Set<string>()
      const refusedDeletes: string[] = []

      config.box.openRouterManagementKey = 'mgmt'
      // OpenRouter gives a key and refuses every revocation the giver asks for.
      globalThis.fetch = Object.assign(
        (input: string | URL | Request, init?: RequestInit) => {
          if (init?.method === 'POST')
            return Promise.resolve(Response.json({ key: 'sk-or', data: { hash: `h2-${hex}` } }))
          refusedDeletes.push(input instanceof Request ? input.url : input.toString())

          return Promise.resolve(new Response('', { status: 500 }))
        },
        { preconnect: savedFetch.preconnect },
      )
      const boxes = boxesDomain(
        async () => true,
        async (hash: string) => {
          revoked.add(hash)

          return true
        },
        // The Box is given its key while the provider kills it.
        async () => {
          await giveBoxOpenRouterKey(device.userId, device.deviceId, hex, () =>
            Promise.reject(new Error('unreachable')),
          ).catch(() => undefined)

          return true
        },
      )

      await col('agent_devices').insertOne({
        ...device,
        box: { provider: 'instabox', teamId: hex, openRouterKeyHash: `h1-${hex}` },
      })
      expect((await runJob(id, plan([boxes]), NOW)).state).toBe('done')
      expect(refusedDeletes).toHaveLength(1)
      expect([...revoked].sort((a, b) => a.localeCompare(b))).toEqual([`h1-${hex}`, `h2-${hex}`])
      expect(await count('mexerica_box_orphan_keys')).toBe(0)
      expect(await count('agent_devices', device)).toBe(0)
    })

    test('a key owed stays until OpenRouter confirms its revocation', async () => {
      const { owner, hex, id } = await teamJob()

      await col('mexerica_box_orphan_keys').insertOne({
        _id: `key:h-${hex}` as never,
        hash: `h-${hex}`,
        teamId: hex,
        userId: owner.hex,
        deviceId: `b-${hex}`,
        recordedAt: NOW,
      })
      const refusing = boxesDomain(
        async () => true,
        async () => false,
        async () => true,
      )

      expect((await runJob(id, plan([refusing]), NOW)).reason).toBe('waiting_provider')
      expect(await count('mexerica_box_orphan_keys', { teamId: hex })).toBe(1)
    })

    test("the Box's tunnel is closed again on a retry until the message goes out", async () => {
      const { owner, hex, id } = await teamJob()
      const closes: string[] = []
      const boxes = boxesDomain(
        async (_userId: string, deviceId: string) => {
          closes.push(deviceId)

          return closes.length > 1
        },
        async () => true,
        async () => true,
      )

      await col('agent_devices').insertOne({
        userId: owner.hex,
        deviceId: `b-${hex}`,
        box: { provider: 'instabox', teamId: hex },
      })
      expect((await runJob(id, plan([boxes]), NOW)).reason).toBe('waiting_provider')
      expect((await runJob(id, plan([boxes]), NOW)).state).toBe('done')
      expect(closes).toEqual([`b-${hex}`, `b-${hex}`])
    })

    test("a team restored before its Box's effect lost the row only under the fence", async () => {
      const { owner, team, hex, id } = await teamJob()
      const device = { userId: owner.hex, deviceId: `b-${hex}` }
      let rowAtRestore = -1
      const restorer = stepsDomain('restorer', 'team', [], () => [], {
        effects: () => [
          {
            key: 'restore',
            run: async () => {
              rowAtRestore = await count('agent_devices', device)
              await col('teams').updateOne({ _id: team }, { $unset: { deletedAt: '' } })

              return true
            },
          },
        ],
      })

      await col('agent_devices').insertOne({
        ...device,
        box: { provider: 'instabox', teamId: hex },
      })
      await runJob(id, plan([restorer, teamBoxesFake()]), NOW)
      // The row went in the block, with the lease and the team still deleted; never after the restore.
      expect(rowAtRestore).toBe(0)
      expect(await count('mexerica_box_departures', { deviceId: device.deviceId })).toBe(1)
      expect((await jobs().findOne({ _id: id }))?.state).toBe('superseded')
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
