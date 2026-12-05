// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
// Only the provider proves a kill, only the manifest's references go, a restore during a batch
// conflicts with it, and blocking holds the lease (MEP-183).
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { accountIdentity } from './account-domains'
import { boxDepartures } from './box-departures'
import { runJob } from './executor'
import { DAY, NOW, ago, col, count, ids, reset, seedTeam, seedUser } from './fixtures'
import { boxesDomain } from './machines'
import { accountParent, teamParent } from './parents'
import { runSteps, stepsDomain } from './steps'
import { ensureJob, jobId, jobs } from './store'

import type { BoxDeparture } from './box-departures'
import type { Domain, Parent } from './types'

const plan = (domains: Domain[], parent: Parent = teamParent) => ({ domains, parent, pending: [] })

async function teamJob() {
  const owner = ids()
  const team = await seedTeam(owner.oid, ago(40))

  await ensureJob('team', team.toHexString(), ago(40), NOW)

  return { owner, team, hex: team.toHexString(), id: jobId('team', team.toHexString(), ago(40)) }
}

const box = (userId: string, deviceId: string, teamId: string, provider = 'instabox') => ({
  userId,
  deviceId,
  box: { provider, teamId },
})

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

if (process.env.TEST_MONGODB_URI) {
  describe('erasure fences', () => {
    beforeAll(async () => {
      await connectDb()
    })
    beforeEach(async () => {
      await reset()
      await col('mexerica_box_departures').deleteMany({})
      await col('origin_fence_rows').deleteMany({})
    })
    afterAll(async () => {
      await closeDb()
    })

    test("deleteBox's word is not a kill: only the provider's answer is, and a pod is no Box", async () => {
      const { owner, hex, id } = await teamJob()
      const asked: string[] = []
      // As deleteBox does on the deployment's account: the row goes and the answer is true.
      const lying = async (userId: string, deviceId: string) => {
        await col('agent_devices').deleteOne({ userId, deviceId })

        return true
      }
      const refused = boxesDomain(
        lying,
        async () => true,
        async (kept: BoxDeparture) => {
          asked.push(kept.deviceId)

          return false
        },
      )

      await col('agent_devices').insertMany([
        box(owner.hex, `b-${hex}`, hex),
        box(owner.hex, `pod-${hex}`, hex, 'k8s'),
      ])
      const outcome = await runJob(id, plan([refused]), NOW)

      expect(outcome.reason).toBe('waiting_provider')
      expect(asked).toEqual([`b-${hex}`])
      // The Box's references stay in its departure until the provider confirms; the pod is untouched.
      expect(await count('mexerica_box_departures', { deviceId: `b-${hex}` })).toBe(1)
      expect(await count('agent_devices', { deviceId: `pod-${hex}` })).toBe(1)
      expect(await count('mexerica_box_departures', { deviceId: `pod-${hex}` })).toBe(0)
    })

    test('a reference that appears during the job is killed before it goes', async () => {
      const { owner, hex, id } = await teamJob()
      const killed: string[] = []
      const boxes = boxesDomain(
        async () => false,
        async () => true,
        async (kept: BoxDeparture) => {
          killed.push(kept.deviceId)
          // A Box deleted with the team after the manifest was saved.
          if (killed.length === 1)
            await boxDepartures().insertOne({
              _id: `${owner.hex}:late-${hex}`,
              userId: owner.hex,
              deviceId: `late-${hex}`,
              teamId: hex,
              box: { provider: 'instabox', teamId: hex },
              recordedAt: NOW,
            })

          return true
        },
      )

      await boxDepartures().insertOne({
        _id: `${owner.hex}:first-${hex}`,
        userId: owner.hex,
        deviceId: `first-${hex}`,
        teamId: hex,
        box: { provider: 'instabox', teamId: hex },
        recordedAt: NOW,
      })
      expect((await runJob(id, plan([boxes]), NOW)).state).toBe('done')
      expect(killed).toEqual([`first-${hex}`, `late-${hex}`])
      expect(await count('mexerica_box_departures', { teamId: hex })).toBe(0)
    })

    test('a team restored while a batch erases conflicts with it', async () => {
      const { team, hex, id } = await teamJob()
      let restoredFirst = false
      let seenInBatch = false
      let restore: Promise<unknown> = Promise.resolve()
      const racing = stepsDomain('racing', 'team', ['origin_fence_rows'], () => [])

      racing.erase = async (target, _manifest, session) => {
        restore = col('teams')
          .updateOne({ _id: team }, { $unset: { deletedAt: '' } })
          .then(() => {
            restoredFirst = true
          })
        await sleep(300)
        seenInBatch = restoredFirst
        if (!restoredFirst)
          await runSteps(
            [{ collection: 'origin_fence_rows', filter: { teamId: target.id } }],
            session,
          )
      }
      await col('origin_fence_rows').insertOne({ teamId: hex })
      await runJob(id, plan([racing]), NOW).catch(() => undefined)
      await restore
      // The restore waits for the batch that fenced the team, and the next run stops the job.
      expect(seenInBatch).toBe(false)
      expect(restoredFirst).toBe(true)
      expect((await jobs().findOne({ _id: id }))?.state).toBe('superseded')
    })

    test('a run that lost its lease blocks nothing', async () => {
      const user = await seedUser(`${ids().hex}@x.test`)
      const hex = user.toHexString()
      const requestedAt = ago(80)

      await col('account_deletion_requests').insertOne({
        _id: hex as never,
        email: 'x',
        requestedAt,
        dueAt: new Date(requestedAt.getTime() + 30 * DAY),
        status: 'requested',
        updatedAt: requestedAt,
      })
      await ensureJob('account', hex, requestedAt, NOW)
      const id = jobId('account', hex, requestedAt)
      const thief = stepsDomain('thief', 'account', [], () => [], {
        block: async (_target, _manifest, session) => {
          await jobs().updateOne({ _id: id }, { $set: { 'lease.token': 'other' } }, { session })
        },
      })

      await runJob(id, plan([thief, accountIdentity], accountParent), NOW).catch(() => undefined)
      const account = await col('users').findOne({ _id: user })

      expect(account?.deletedAt).toBeUndefined()
      expect(account?.sessionsInvalidBefore).toBeUndefined()
    })
  })
}
