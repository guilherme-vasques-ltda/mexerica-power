// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
// A run that crashes or loses its lease anywhere never leaves a job stuck or erasing (MEP-183).
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { keepBoxDeparture } from './box-departures'
import { runJob } from './executor'
import { DAY, NOW, ago, col, count, ids, reset, seedTeam, seedUser } from './fixtures'
import { boxesDomain } from './machines'
import { accountParent, teamParent } from './parents'
import { eraseOriginData } from './run'
import { stepsDomain } from './steps'
import { ensureJob, jobId, jobs, manifests } from './store'

import type { Plan } from './executor'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { Domain, Parent } from './types'

const SCRATCH = 'origin_hardening_rows'

/** A domain that erases the team's rows of a scratch collection. */
const rows = (name: string): Domain =>
  stepsDomain(name, 'team', [SCRATCH], (target) => [
    { collection: SCRATCH, filter: { teamId: target.id, domain: name } },
  ])

const plan = (domains: Domain[], parent: Parent = teamParent): Plan => ({
  domains,
  parent,
  pending: [],
})

async function teamJob(deletedAt = ago(40)) {
  const team = await seedTeam(ids().oid, deletedAt)

  await ensureJob('team', team.toHexString(), deletedAt, NOW)

  return { team, id: jobId('team', team.toHexString(), deletedAt) }
}

const jobOf = (id: string) => jobs().findOne({ _id: id })

if (process.env.TEST_MONGODB_URI) {
  describe('erasure jobs that crash or lose their lease', () => {
    beforeAll(async () => {
      await connectDb()
    })
    beforeEach(async () => {
      await reset()
      await col(SCRATCH).deleteMany({})
      await col('mexerica_box_departures').deleteMany({})
    })
    afterAll(async () => {
      await closeDb()
    })

    test("a team's Box deleted with the team is still killed and its key revoked", async () => {
      const owner = ids()
      const team = await seedTeam(owner.oid, ago(40))
      const box = {
        userId: owner.hex,
        deviceId: `box-${team.toHexString()}`,
        box: { provider: 'instabox', teamId: team.toHexString(), openRouterKeyHash: 'kh' },
      } as unknown as AgentDevice
      const killed: string[] = []
      const keys: string[] = []
      let confirm = false
      const boxes = boxesDomain(
        async () => false,
        async (hash) => {
          keys.push(hash)

          return confirm
        },
        async (departure) => {
          killed.push(departure.deviceId)

          return confirm
        },
      )

      // What deleting the team does: the references first, then the row, the kill unconfirmed.
      expect(await keepBoxDeparture(box)).toBe(true)
      await eraseOriginData(NOW, [boxes], () => [])
      const job = await jobs().findOne({ identity: team.toHexString() })

      expect(job?.hold?.reason).toBe('waiting_provider')
      expect(killed).toEqual([box.deviceId])
      expect(keys).toEqual(['kh'])
      expect(await count('mexerica_box_departures', { teamId: team.toHexString() })).toBe(1)
      confirm = true
      await jobs().updateOne({ _id: job!._id }, { $set: { 'hold.until': NOW } })
      await eraseOriginData(NOW, [boxes], () => [])
      expect((await jobOf(job!._id))?.state).toBe('done')
      expect(await count('mexerica_box_departures', { teamId: team.toHexString() })).toBe(0)
      expect(await count('teams', { _id: team })).toBe(0)
    })

    test('a run that lost its lease between two batches erases nothing more', async () => {
      const { team, id } = await teamJob()
      const thief: Domain = {
        ...rows('thief'),
        erase: async (_target, _manifest, session) => {
          await jobs().updateOne({ _id: id }, { $set: { 'lease.token': 'other' } }, { session })
        },
      }

      await col(SCRATCH).insertOne({ teamId: team.toHexString(), domain: 'victim' })
      await runJob(id, plan([thief, rows('victim')]), NOW).catch(() => undefined)
      expect(await count(SCRATCH, { domain: 'victim' })).toBe(1)
      expect((await jobOf(id))?.state).toBe('children')
    })

    test('a crash after erasing the parent leaves it, and the next run finishes', async () => {
      const { team, id } = await teamJob()
      const crashing: Parent = {
        ...teamParent,
        erase: async (target, generation, session) => {
          await teamParent.erase(target, generation, session)
          throw new Error('crash')
        },
      }

      await runJob(id, plan([rows('a')], crashing), NOW)
      expect(await count('teams', { _id: team })).toBe(1)
      expect((await jobOf(id))?.parentsDone).toBeUndefined()
      await jobs().updateOne({ _id: id }, { $unset: { hold: '' } })
      expect((await runJob(id, plan([rows('a')]), NOW)).state).toBe('done')
      expect(await count('teams', { _id: team })).toBe(0)
    })

    test('a domain added while the job waits for it is discovered before the parent goes', async () => {
      const { team, id } = await teamJob()

      await col(SCRATCH).insertOne({ teamId: team.toHexString(), domain: 'late' })
      const first = await runJob(id, { ...plan([rows('a')]), pending: [SCRATCH] }, NOW)

      expect(first.reason).toBe('pending_domains')
      await jobs().updateOne({ _id: id }, { $unset: { hold: '' } })
      expect((await runJob(id, plan([rows('a'), rows('late')]), NOW)).state).toBe('done')
      expect(await count(SCRATCH, { domain: 'late' })).toBe(0)
      expect(await count('teams', { _id: team })).toBe(0)
    })

    test('the receipt, the completed request and the manifests go together', async () => {
      const user = await seedUser(`${ids().hex}@x.test`)
      const requestedAt = ago(80)
      const hex = user.toHexString()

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
      const domain = stepsDomain('person', 'account', [SCRATCH], () => [])
      const failing: Parent = {
        ...accountParent,
        complete: async () => {
          throw new Error('crash')
        },
      }

      await runJob(id, plan([domain], failing), NOW)
      const held = await jobOf(id)

      // The account is gone, but no receipt, no completed request, and the manifests stay.
      expect(await count('users', { _id: user })).toBe(0)
      expect(held?.state).toBe('verify')
      expect(held?.receipt).toBeUndefined()
      expect(await count('account_deletion_requests', { _id: hex, status: 'completed' })).toBe(0)
      expect(await manifests().countDocuments({ jobId: id })).toBe(1)
      await jobs().updateOne({ _id: id }, { $unset: { hold: '' } })
      expect((await runJob(id, plan([domain], accountParent), NOW)).state).toBe('done')
      expect(await count('account_deletion_requests', { _id: hex, status: 'completed' })).toBe(1)
      expect(await manifests().countDocuments({ jobId: id })).toBe(0)
    })
  })
}
