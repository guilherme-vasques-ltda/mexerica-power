// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
// An OpenRouter key is owed from before it is asked for until it is on its Box or revoked: a
// team's receipt waits for it, a sweep revokes one left after, and a Box deleted with its team
// keeps the key it had when it went (MEP-183).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { deleteTeamBoxes } from '@/lib/agent/devices/box-delete'
import { giveBoxOpenRouterKey } from '@/lib/agent/devices/box-openrouter'
import { listTeamBoxes } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'

import { runJob } from './executor'
import { NOW, ago, col, count, ids, reset, seedTeam } from './fixtures'
import { boxesDomain } from './machines'
import { teamParent } from './parents'
import { eraseOriginData } from './run'
import { ensureJob, jobId } from './store'

const OWED = 'mexerica_box_orphan_keys'
const savedFetch = globalThis.fetch
const unreachable = () => Promise.reject(new Error('unreachable'))

/** OpenRouter: POST answers with `gift`, a DELETE answers `deleteStatus`. Calls are recorded. */
function openRouter(gift: () => Promise<Response>, deleteStatus: number) {
  const calls: string[] = []

  config.box.openRouterManagementKey = 'mgmt'
  globalThis.fetch = Object.assign(
    (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input)

      calls.push(`${init?.method ?? 'GET'} ${url.split('/').pop()!}`)
      if (init?.method === 'POST') return gift()

      return Promise.resolve(new Response('', { status: deleteStatus }))
    },
    { preconnect: savedFetch.preconnect },
  )

  return calls
}

async function teamJob() {
  const owner = ids()
  const team = await seedTeam(owner.oid, ago(40))

  await ensureJob('team', team.toHexString(), ago(40), NOW)

  return { owner, hex: team.toHexString(), id: jobId('team', team.toHexString(), ago(40)) }
}

async function until(done: () => boolean) {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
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

    test("a key still being given holds its team's receipt until it is revoked", async () => {
      const { owner, hex, id } = await teamJob()
      const device = { userId: owner.hex, deviceId: `b-${hex}` }
      const reply = Promise.withResolvers<Response>()
      const calls = openRouter(() => reply.promise, 500)
      const revoked: string[] = []
      const boxes = boxesDomain(
        async () => true,
        async (hash: string) => {
          revoked.push(hash)

          return true
        },
        async () => true,
      )
      const plan = { domains: [boxes], parent: teamParent, pending: [] }

      await col('agent_devices').insertOne({
        ...device,
        box: { provider: 'instabox', teamId: hex },
      })
      const giving = giveBoxOpenRouterKey(device.userId, device.deviceId, hex, unreachable).catch(
        (error: unknown) => error,
      )

      await until(() => calls.length > 0)
      // OpenRouter has not answered: the key may exist, so the receipt waits.
      expect((await runJob(id, plan, NOW)).reason).toBe('waiting_provider')
      expect(await count('agent_devices', device)).toBe(0)
      reply.resolve(Response.json({ key: 'sk-or', data: { hash: `h-${hex}` } }))
      expect(await giving).toMatchObject({ code: 'box_gone' })
      // The giver's own revocation was refused: the key stays owed, with its hash.
      expect(calls).toEqual(['POST keys', `DELETE h-${hex}`])
      expect(await count(OWED, { teamId: hex, hash: `h-${hex}` })).toBe(1)
      let state = ''

      for (let i = 0; i < 4 && state !== 'done'; i++) state = (await runJob(id, plan, NOW)).state
      expect(state).toBe('done')
      expect(revoked).toEqual([`h-${hex}`])
      expect(await count(OWED)).toBe(0)
    })

    test('a key owed after the receipt, or by a team never erased, is revoked by the sweep', async () => {
      const team = ids().hex
      const old = new Date(NOW.getTime() - 60 * 60 * 1000)
      const calls = openRouter(() => Promise.reject(new Error('no gift')), 200)

      await col('agent_devices').insertOne({
        userId: team,
        deviceId: 'carried',
        box: { provider: 'instabox', teamId: team, openRouterKeyHash: 'h-carried' },
      })
      await col(OWED).insertMany([
        {
          _id: 'key:h-left',
          hash: 'h-left',
          teamId: team,
          userId: team,
          deviceId: 'd',
          recordedAt: old,
        },
        {
          _id: 'gift:carried',
          hash: 'h-carried',
          teamId: team,
          userId: team,
          deviceId: 'carried',
          recordedAt: old,
        },
        {
          _id: 'gift:flying',
          hash: 'h-flying',
          teamId: team,
          userId: team,
          deviceId: 'f',
          recordedAt: NOW,
        },
        { _id: 'gift:unknown', teamId: team, userId: team, deviceId: 'x', recordedAt: old },
      ] as never[])
      await eraseOriginData(NOW, [], () => [])
      // Only the key no Box carries is revoked; one still in its grace or without a hash waits.
      expect(calls).toEqual(['DELETE h-left'])
      expect(
        (await col(OWED).find({}).toArray())
          .map((owed) => String(owed._id))
          .sort((a, b) => a.localeCompare(b)),
      ).toEqual(['gift:flying', 'gift:unknown'])
    })

    test('a key is not asked for when its debt cannot be written', async () => {
      const owner = ids()
      const calls = openRouter(
        () => Promise.resolve(Response.json({ key: 'k', data: { hash: 'h' } })),
        200,
      )

      await db()
        .collection(OWED)
        .drop()
        .catch(() => undefined)
      await db().createCollection(OWED, { validator: { _id: { $type: 'int' } } })
      try {
        await col('agent_devices').insertOne({
          userId: owner.hex,
          deviceId: 'b',
          box: { provider: 'instabox', teamId: 't' },
        })
        await expect(giveBoxOpenRouterKey(owner.hex, 'b', 't', unreachable)).rejects.toThrow()
        expect(calls).toEqual([])
        expect((await col('agent_devices').findOne({ userId: owner.hex }))?.box).not.toHaveProperty(
          'openRouterKeyHash',
        )
      } finally {
        await db().collection(OWED).drop()
      }
    })

    test("a team's Box given a key after it was listed keeps that key owed when its revocation fails", async () => {
      const owner = ids()
      const team = ids().hex
      const device = { userId: owner.hex, deviceId: `b-${team}` }
      const calls = openRouter(() => Promise.reject(new Error('no gift')), 500)

      await col('agent_devices').insertOne({
        ...device,
        box: { provider: 'instabox', teamId: team },
      })
      const listed = await listTeamBoxes(team)

      // The key lands between the listing and the deletion.
      await col('agent_devices').updateOne(device, { $set: { 'box.openRouterKeyHash': 'h-late' } })
      await deleteTeamBoxes(team, listed)
      expect(calls).toEqual(['DELETE h-late'])
      expect(await count('agent_devices', device)).toBe(0)
      expect(await count(OWED, { hash: 'h-late', teamId: team, ...device })).toBe(1)
    })
  })
}
