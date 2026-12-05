// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
// Every batch fences its parent, a queued revocation is no proof, a session ends with the block,
// and a key made after the manifest is revoked too (MEP-183).
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { sessionIsLive } from '@/mexerica/session-tunnels'

import { accountIdentity } from './account-domains'
import { accountTeams } from './account-teams'
import { runJob } from './executor'
import { DAY, NOW, ago, col, count, ids, reset, seedTeam, seedUser } from './fixtures'
import { boxesDomain } from './machines'
import { accountParent, teamParent } from './parents'
import { runSteps, stepsDomain } from './steps'
import { ensureJob, jobId, jobs } from './store'

import type { Domain, Parent, Target } from './types'

const SCRATCH = 'origin_proof_rows'
const plan = (domains: Domain[], parent: Parent = teamParent) => ({ domains, parent, pending: [] })
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function teamJob() {
  const owner = ids()
  const team = await seedTeam(owner.oid, ago(40))

  await ensureJob('team', team.toHexString(), ago(40), NOW)

  return { owner, team, hex: team.toHexString(), id: jobId('team', team.toHexString(), ago(40)) }
}

async function accountJob() {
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

  return { user, hex, id: jobId('account', hex, requestedAt) }
}

/** A domain whose erase is the job's second batch, and runs `write` from outside meanwhile. */
function racing(write: () => Promise<unknown>) {
  const seen = {
    first: false,
    during: false,
    after: false,
    done: Promise.resolve() as Promise<unknown>,
  }
  const first = stepsDomain('first', 'team', [], () => [])
  const second = stepsDomain('second', 'team', [SCRATCH], () => [])

  first.erase = async () => {
    seen.first = true
  }
  second.erase = async (target, _manifest, session) => {
    seen.done = write().then(() => {
      seen.after = true
    })
    await sleep(300)
    seen.during = seen.after
    await runSteps([{ collection: SCRATCH, filter: { id: target.id } }], session)
  }
  // Outside any batch: the next step's check runs only once the write landed, whatever its timing.
  second.stale = async () => {
    await seen.done

    return false
  }

  return { seen, domains: [first, second] }
}

if (process.env.TEST_MONGODB_URI) {
  describe('erasure proofs', () => {
    beforeAll(async () => {
      await connectDb()
    })
    beforeEach(async () => {
      await reset()
      for (const name of [
        SCRATCH,
        'mexerica_box_departures',
        'mexerica_composio_revocations',
        'mexerica_composio_connections',
        'mexerica_composio_connection_pending',
      ])
        await col(name).deleteMany({})
    })
    afterAll(async () => {
      await closeDb()
    })

    test('a team restored during the second batch of a lease waits for it', async () => {
      const { team, hex, id } = await teamJob()
      const { seen, domains } = racing(() =>
        col('teams').updateOne({ _id: team }, { $unset: { deletedAt: '' } }),
      )

      await col(SCRATCH).insertOne({ id: hex })
      await runJob(id, plan(domains), NOW).catch(() => undefined)
      await seen.done
      expect(seen.first).toBe(true)
      expect(seen.during).toBe(false)
      expect(seen.after).toBe(true)
      expect((await jobs().findOne({ _id: id }))?.state).toBe('superseded')
      // The fence leaves nothing on the team.
      expect(Object.keys((await col('teams').findOne({ _id: team }))!)).not.toContain(
        'mexericaErasureFence',
      )
    })

    test('a batch that finds its generation gone ends the job as superseded at once', async () => {
      const { team, id } = await teamJob()
      const restoring = stepsDomain('restoring', 'team', [], () => [], {
        // Committed with this batch, so the next batch of the same step is the first to see it.
        block: async (_target, _manifest, session) => {
          await col('teams').updateOne({ _id: team }, { $unset: { deletedAt: '' } }, { session })
        },
      })
      const blocked: string[] = []
      const next = stepsDomain('next', 'team', [], () => [], {
        block: async (target) => {
          blocked.push(target.id)
        },
      })

      expect((await runJob(id, plan([restoring, next]), NOW)).state).toBe('superseded')
      expect(blocked).toEqual([])
      expect((await jobs().findOne({ _id: id }))?.state).toBe('superseded')
    })

    test('a request made again during the second batch waits for it, and shows no fence', async () => {
      const { hex, id } = await accountJob()
      const { seen, domains } = racing(() =>
        col('account_deletion_requests').updateOne(
          { _id: hex as never },
          { $set: { requestedAt: ago(1), updatedAt: ago(1) } },
        ),
      )

      for (const domain of domains) domain.kind = 'account'
      await col(SCRATCH).insertOne({ id: hex })
      await runJob(id, plan(domains, accountParent), NOW).catch(() => undefined)
      await seen.done
      expect(seen.during).toBe(false)
      expect(seen.after).toBe(true)
      expect((await jobs().findOne({ _id: id }))?.state).toBe('superseded')
      expect(
        Object.keys((await col('account_deletion_requests').findOne({ _id: hex as never }))!),
      ).not.toContain('mexericaErasureFence')
    })

    test("a team's Mexerica Plugins revocation counts only once nothing of it is left", async () => {
      const owner = ids()
      const team = (await seedTeam(owner.oid, ago(1))).toHexString()
      const target: Target = {
        kind: 'account',
        id: owner.hex,
        oid: owner.oid,
        jobId: 'j',
        now: NOW,
      }

      // The team this account job marked deleted, linked as its child.
      await jobs().insertOne({ _id: 'j', children: [jobId('team', team, ago(1))] } as never)
      const [effect] = accountTeams.effects!(target, {
        counts: {},
        refs: { owned: [{ teamId: team }] },
      })

      // A revocation the provider never confirmed, out of attempts.
      await col('mexerica_composio_revocations').insertOne({
        _id: `acc-${team}` as never,
        teamId: team.toUpperCase(),
        userId: owner.hex,
        via: 'team_deleted',
        attempts: 12,
        nextAttemptAt: NOW,
        createdAt: NOW,
        failedAt: NOW,
      })
      expect(await effect!.run()).toBe(false)
      await col('mexerica_composio_revocations').deleteMany({})
      expect(await effect!.run()).toBe(true)
    })

    test("the account's sessions end with the block, before any provider answers", async () => {
      const { hex, id } = await accountJob()
      const sessionId = new ObjectId()
      const waiting = stepsDomain('waiting', 'account', [], () => [], {
        effects: () => [{ key: 'never', run: async () => false }],
      })

      await col('user_sessions').insertOne({
        _id: sessionId,
        userId: hex,
        expiresAt: new Date('2100-01-01T00:00:00Z'),
      })
      expect(await sessionIsLive(hex, sessionId.toHexString())).toBe(true)
      const outcome = await runJob(id, plan([accountIdentity, waiting], accountParent), NOW)

      expect(outcome.reason).toBe('waiting_provider')
      expect(await sessionIsLive(hex, sessionId.toHexString())).toBe(false)
    })

    test('a key a known Box got after the manifest is revoked before its reference goes', async () => {
      const { owner, hex, id } = await teamJob()
      const revoked: string[] = []
      const boxes = boxesDomain(
        async (userId: string, deviceId: string) => {
          await col('agent_devices').deleteOne({ userId, deviceId })

          return true
        },
        async (keyHash: string) => {
          revoked.push(keyHash)

          return true
        },
        async () => true,
      )
      const rekey = stepsDomain('rekey', 'team', [], () => [], {
        block: async () => {
          await col('agent_devices').updateOne(
            { deviceId: `b-${hex}` },
            { $set: { 'box.openRouterKeyHash': `h2-${hex}` } },
          )
        },
      })

      await col('agent_devices').insertOne({
        userId: owner.hex,
        deviceId: `b-${hex}`,
        box: { provider: 'instabox', teamId: hex, openRouterKeyHash: `h1-${hex}` },
      })
      expect((await runJob(id, plan([rekey, boxes]), NOW)).state).toBe('done')
      expect(new Set(revoked)).toEqual(new Set([`h1-${hex}`, `h2-${hex}`]))
      expect(await count('agent_devices', { deviceId: `b-${hex}` })).toBe(0)
      expect(await count('mexerica_box_departures', { teamId: hex })).toBe(0)
    })
  })
}
