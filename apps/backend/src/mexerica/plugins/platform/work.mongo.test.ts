/* eslint-disable max-lines, prefer-const, sonarjs/pseudo-random -- scenarios; event ids only need to differ */
// Plugin jobs and events: leases, dedupe, uncertain effects, stale generations, cross-team events. Needs TEST_MONGODB_URI.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { ACTIVITY_COLLECTION, pluginActivity } from './activity'
import { createEvents } from './events'
import { JOB_LIMITS, UncertainEffect, backoff, createJobs, startPlatformWork } from './jobs'
import { createLifecycle } from './lifecycle'
import { FIXTURE_ID, fixtureManifest } from './lifecycle.fixture'
import { decide } from './policy'
import { ResourceTable } from './resources'
import { COLLECTION, pluginStore } from './store'
import { WORK_COLLECTION, jobRowId, work } from './work'

import type { PluginEvent } from './events'
import type { JobKind, JobRun } from './jobs'
import type { PluginModule } from './lifecycle'
import type { InstanceKey, InstanceRow } from './store'
import type { JobRow } from './work'

const run = new ObjectId().toHexString()
const EVENT = `${FIXTURE_ID}.changed`
const teams: string[] = []
let n = 0
const manifest = fixtureManifest({
  kind: ['tool', 'trigger'],
  jobs: [{ id: 'sync', everySeconds: 60, timeoutSeconds: 5 }],
  events: { publish: [EVENT], subscribe: [EVENT] },
  permissions: [
    { operation: 'read', resource: 'notes', scopes: ['team'], purpose: 'Read the team notes.' },
    { operation: 'read', resource: EVENT, scopes: ['team'], purpose: 'Hear when notes change.' },
  ],
})
const instanceOf = async (key: InstanceKey): Promise<InstanceRow | undefined> => {
  const found = await pluginStore.get(key)

  return found.found ? found.row : undefined
}

type Probe = {
  runs: number
  delivered: string[]
  during?: () => Promise<unknown>
  fail?: () => unknown
}

function setup() {
  const teamId = `team-${run}-${n++}`
  const key: InstanceKey = {
    teamId,
    pluginId: FIXTURE_ID,
    instanceId: 'main',
    subjectKind: 'team',
    subjectId: teamId,
  }
  const probe: Probe = { runs: 0, delivered: [] }
  const clock = { at: Date.parse('2026-12-21T10:00:00Z') }
  let events!: ReturnType<typeof createEvents>
  const module: PluginModule = {
    activate(host) {
      host.handler('job:sync', async (_input, guard) => {
        await guard()
        probe.runs++
        await probe.during?.()
        if (probe.fail) throw probe.fail()
      })
      host.listener(() =>
        events.subscribe({
          key,
          generation: host.generation,
          name: EVENT,
          deliver: async (d) => {
            probe.delivered.push(`${d.ref}:${d.depth}`)
          },
        }),
      )
    },
  }
  const lifecycle = createLifecycle({
    store: pluginStore,
    resources: new ResourceTable(),
    manifest: () => manifest,
    module: () => module,
    activity: pluginActivity,
    onStop: (k) => jobs().cancelInstance(k),
    onActive: (k) => jobs().scheduleInstance(k),
  })
  const holder = createLifecycle({
    store: pluginStore,
    resources: new ResourceTable(),
    manifest: () => manifest,
    module: () => ({ activate() {} }),
    activity: pluginActivity,
  })
  const policy = { store: pluginStore, manifests: () => manifest, serverAllows: () => true }

  events = createEvents({
    manifest: () => manifest,
    instance: instanceOf,
    decide: (auth, req) => decide(policy, auth, req),
    now: () => clock.at,
  })
  const kinds: { current: JobKind } = { current: 'effect' }
  const jobs = (owner = 'p1') =>
    createJobs({
      manifest: () => manifest,
      instance: instanceOf,
      run: (k, jobId, r: JobRun) => lifecycle.invoke(k, `job:${jobId}`, r),
      kind: () => kinds.current,
      now: () => clock.at,
      owner,
    })

  teams.push(teamId)

  return { teamId, key, probe, clock, lifecycle, holder, jobs, events, kinds }
}
const op = (key: InstanceKey, operationId = 'op') => ({ key, operationId, actor: 'owner-1' })
const consent = { by: 'owner-1' }

async function activeInstance(s: ReturnType<typeof setup>, holderId = 'user-1') {
  await s.lifecycle.install(op(s.key))
  await s.lifecycle.activate(op(s.key), consent)
  const userKey: InstanceKey = { ...s.key, subjectKind: 'user', subjectId: holderId }

  await s.holder.install(op(userKey))
  await s.holder.activate(op(userKey), consent)
}
const row = (s: ReturnType<typeof setup>) =>
  work().findOne({ _id: jobRowId(s.key, 'sync') }) as Promise<JobRow | null>
const event = (s: ReturnType<typeof setup>, over: Partial<PluginEvent> = {}): PluginEvent => ({
  v: 1,
  id: `evt-${Math.random().toString(36).slice(2)}`,
  teamId: s.teamId,
  source: { pluginId: FIXTURE_ID, instanceId: 'main', generation: 0 },
  holderId: 'user-1',
  name: EVENT,
  ref: 'note_1',
  depth: 0,
  ...over,
})

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  await connectDb()
})
afterAll(async () => {
  for (const name of [COLLECTION, WORK_COLLECTION, ACTIVITY_COLLECTION])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: teams } })
  await closeDb()
})

describe('jobs', () => {
  test('two processes and a restart run a due job once', async () => {
    const s = setup()

    await activeInstance(s)
    expect(await row(s)).toMatchObject({ state: 'idle', generation: 0 })
    await s.jobs().tick()
    expect(s.probe.runs).toBe(0)
    s.clock.at += 61_000
    await Promise.all([s.jobs('p1').tick(), s.jobs('p2').tick(), s.jobs('p3').tick()])
    expect(s.probe.runs).toBe(1)
    await s.jobs('p4').tick()
    expect(s.probe.runs).toBe(1)
    s.clock.at += 61_000
    await s.jobs('p4').tick()
    expect(s.probe.runs).toBe(2)
  })

  test('a generation that is no longer current is refused, before and during the run', async () => {
    const s = setup()

    await activeInstance(s)
    s.clock.at += 61_000
    s.probe.during = async () => {
      await s.lifecycle.deactivate(op(s.key, 'off'))
    }
    await s.jobs().tick()
    expect(s.probe.runs).toBe(1)
    expect(await row(s)).toMatchObject({ state: 'uncertain' })
    s.probe.during = undefined
    await work().deleteOne({ _id: jobRowId(s.key, 'sync') })
    await work().insertOne({
      _id: jobRowId(s.key, 'sync'),
      kind: 'job',
      teamId: s.teamId,
      pluginId: FIXTURE_ID,
      instanceId: 'main',
      jobId: 'sync',
      generation: 0,
      everySeconds: 60,
      timeoutSeconds: 5,
      state: 'idle',
      attempts: 0,
      leaseEpoch: 0,
      nextRunAt: new Date(s.clock.at),
    })
    await s.jobs().tick()
    expect(s.probe.runs).toBe(1)
    expect(await row(s)).toBeNull()
  })

  test('switching off cancels the jobs and the listeners; switching on schedules again', async () => {
    const s = setup()

    await activeInstance(s)
    expect(
      await s.events.publish(
        event(s, { source: { pluginId: FIXTURE_ID, instanceId: 'main', generation: 0 } }),
      ),
    ).toMatchObject({ status: 'delivered', delivered: 1 })
    await s.lifecycle.deactivate(op(s.key, 'off'))
    expect(await row(s)).toBeNull()
    s.clock.at += 61_000
    await s.jobs().tick()
    expect(s.probe.runs).toBe(0)
    expect(await s.events.publish(event(s))).toMatchObject({
      status: 'refused',
      reason: 'stale_generation',
    })
    await s.lifecycle.activate(op(s.key, 'on'))
    expect(await row(s)).toMatchObject({ state: 'idle', generation: 1 })
  })

  test('a missed queue is skipped rather than replayed', async () => {
    const s = setup()

    await activeInstance(s)
    s.clock.at += 10 * 60_000
    await s.jobs().tick()
    expect(s.probe.runs).toBe(0)
    expect((await row(s))!.nextRunAt.getTime()).toBe(s.clock.at + 60_000)
  })

  test('a recoverable failure backs off, gives up after the limit and never blocks the schedule', async () => {
    const s = setup()

    s.kinds.current = 'read'
    await activeInstance(s)
    s.probe.fail = () => new Error('boom')
    s.clock.at += 61_000
    await s.jobs().tick()
    expect(await row(s)).toMatchObject({ state: 'idle', attempts: 1 })
    expect((await row(s))!.nextRunAt.getTime()).toBe(s.clock.at + backoff(1))
    await s.jobs().tick()
    expect(s.probe.runs).toBe(1)
    s.clock.at += backoff(1) + 1
    await s.jobs().tick()
    s.clock.at += backoff(2) + 1
    await s.jobs().tick()
    expect(s.probe.runs).toBe(JOB_LIMITS.attempts)
    expect(await row(s)).toMatchObject({ state: 'idle', attempts: 0 })
    expect((await row(s))!.nextRunAt.getTime()).toBe(s.clock.at + 60_000)
  })

  test('an uncertain effect is not repeated: it becomes a pending item until resolved', async () => {
    const s = setup()

    await activeInstance(s)
    s.probe.fail = () => new UncertainEffect()
    s.clock.at += 61_000
    await s.jobs().tick()
    expect(await row(s)).toMatchObject({ state: 'uncertain' })
    s.probe.fail = undefined
    s.clock.at += 10 * 60_000
    await s.jobs().tick()
    expect(s.probe.runs).toBe(1)
    const pending = await s.jobs().pending(s.teamId)

    expect(pending).toEqual([
      { pluginId: FIXTURE_ID, instanceId: 'main', jobId: 'sync', pendingId: expect.any(String) },
    ])
    await s.lifecycle.deactivate(op(s.key, 'off'))
    expect(await row(s)).toMatchObject({ state: 'uncertain' })
    await s.lifecycle.activate(op(s.key, 'on'))
    await s.jobs().tick()
    expect(s.probe.runs).toBe(1)
    expect(await row(s)).toMatchObject({ state: 'uncertain', generation: 1 })
    expect(await s.jobs().resolvePending(s.key, 'sync', pending[0]!.pendingId)).toBe(true)
    expect(await row(s)).toMatchObject({ state: 'idle' })
  })

  test('resolving an old pending item cannot release a newer occurrence of the job', async () => {
    const s = setup()
    const firstWorker = s.jobs('p1')
    const secondWorker = s.jobs('p2')

    await activeInstance(s)
    s.probe.fail = () => new UncertainEffect()
    s.clock.at += 61_000
    await firstWorker.tick()
    // A pending item from before occurrence IDs existed can still be reviewed.
    await work().updateOne({ _id: jobRowId(s.key, 'sync') }, { $unset: { pendingId: '' } })
    const [old] = await firstWorker.pending(s.teamId)

    if (!old) throw new Error('Missing first pending occurrence')
    expect(await secondWorker.pending(s.teamId)).toEqual([old])
    expect(await secondWorker.resolvePending(s.key, 'sync', old.pendingId)).toBe(true)
    s.clock.at += 60_000
    await secondWorker.tick()
    const [current] = await secondWorker.pending(s.teamId)

    if (!current) throw new Error('Missing second pending occurrence')
    expect(current.pendingId).not.toBe(old.pendingId)
    expect(await firstWorker.resolvePending(s.key, 'sync', old.pendingId)).toBe(false)
    expect(await firstWorker.pending(s.teamId)).toEqual([current])
    expect(await firstWorker.resolvePending(s.key, 'sync', current.pendingId)).toBe(true)
  })

  test('a failed lookup after an effect does not run the effect again', async () => {
    const s = setup()

    await activeInstance(s)
    s.probe.fail = () => new Error('lookup failed')
    s.clock.at += 61_000
    await s.jobs('p1').tick()
    expect(await row(s)).toMatchObject({ state: 'uncertain' })
    s.clock.at += backoff(1) + 1
    await s.jobs('p2').tick()
    expect(s.probe.runs).toBe(1)
  })

  test('a timed-out effect ignores its late result and resolution waits for the next period', async () => {
    const s = setup()
    const response = Promise.withResolvers<void>()
    const entered = Promise.withResolvers<void>()

    await activeInstance(s)
    await work().updateOne({ _id: jobRowId(s.key, 'sync') }, { $set: { timeoutSeconds: 1 } })
    s.probe.during = () => {
      entered.resolve()

      return response.promise
    }
    s.clock.at += 61_000
    const first = s.jobs('p1').tick()

    await entered.promise
    const other = s.jobs('p2')

    await other.tick()
    expect(s.probe.runs).toBe(1)
    await first
    response.resolve()
    s.clock.at += backoff(1) + 1
    await other.tick()
    expect(await row(s)).toMatchObject({ state: 'uncertain' })
    const [pending] = await other.pending(s.teamId)
    const resolutions = await Promise.all([
      s.jobs('p1').resolvePending(s.key, 'sync', pending!.pendingId),
      other.resolvePending(s.key, 'sync', pending!.pendingId),
    ])

    expect(resolutions.filter(Boolean)).toHaveLength(1)
    s.clock.at += 59_999
    await other.tick()
    expect(s.probe.runs).toBe(1)
    s.clock.at++
    await other.tick()
    expect(s.probe.runs).toBe(2)
  })

  test('a timed-out read keeps its retry schedule', async () => {
    const s = setup()
    const response = Promise.withResolvers<void>()

    s.kinds.current = 'read'
    await activeInstance(s)
    await work().updateOne({ _id: jobRowId(s.key, 'sync') }, { $set: { timeoutSeconds: 1 } })
    s.probe.during = () => response.promise
    s.clock.at += 61_000
    await s.jobs('p1').tick()
    expect(await row(s)).toMatchObject({
      state: 'idle',
      attempts: 1,
      nextRunAt: new Date(s.clock.at + backoff(1)),
    })
    response.resolve()
    s.clock.at += backoff(1)
    await s.jobs('p2').tick()
    expect(s.probe.runs).toBe(2)
  })

  test('a write that fails in transit stays pending after a restart and is not sent again', async () => {
    const s = setup()

    await activeInstance(s)
    s.probe.fail = () => new Error('connection lost after the write left')
    s.clock.at += 61_000
    await s.jobs().tick()
    s.probe.fail = undefined
    s.clock.at += backoff(1) + 1
    await s.jobs('new-process').tick()
    expect(s.probe.runs).toBe(1)
    expect(await row(s)).toMatchObject({ state: 'uncertain' })
  })

  test('switching off and on during a write keeps it pending, even after its late reply', async () => {
    const s = setup()
    const entered = Promise.withResolvers<void>()
    const reply = Promise.withResolvers<void>()

    await activeInstance(s)
    s.probe.during = async () => {
      entered.resolve()
      await reply.promise
    }
    s.clock.at += 61_000
    const first = s.jobs().tick()

    await entered.promise
    await s.lifecycle.deactivate(op(s.key, 'off'))
    await s.lifecycle.activate(op(s.key, 'on'), consent)
    reply.resolve()
    await first
    s.clock.at += 10 * 60_000
    await s.jobs().tick()
    expect(s.probe.runs).toBe(1)
    expect(await row(s)).toMatchObject({ state: 'uncertain' })
  })

  test('after a crash an expired lease is retried only for a read job', async () => {
    for (const [kind, runs, state] of [
      ['effect', 0, 'uncertain'],
      ['read', 1, 'idle'],
    ] as const) {
      const s = setup()

      await activeInstance(s)
      s.kinds.current = kind
      await work().updateOne(
        { _id: jobRowId(s.key, 'sync') },
        {
          $set: {
            state: 'running',
            leaseOwner: 'dead',
            leaseUntil: new Date(s.clock.at - 1),
            leaseEpoch: 7,
            nextRunAt: new Date(s.clock.at - 30_000),
          },
        },
      )
      await s.jobs().tick()
      expect(s.probe.runs).toBe(runs)
      expect(await row(s)).toMatchObject({ state })
    }
  })

  test('a late result from an expired lease cannot complete or audit a pending effect', async () => {
    const s = setup()
    const response = Promise.withResolvers<void>()
    const entered = Promise.withResolvers<void>()

    await activeInstance(s)
    s.clock.at += 61_000
    s.probe.during = () => {
      entered.resolve()

      return response.promise
    }
    const first = s.jobs('p1').tick()

    await entered.promise
    s.clock.at += JOB_LIMITS.leaseGraceMs + 5_001
    await s.jobs('p2').tick()
    expect(await row(s)).toMatchObject({ state: 'uncertain' })
    response.resolve()
    await first
    expect(await row(s)).toMatchObject({ state: 'uncertain' })
    expect(s.probe.runs).toBe(1)
    expect(
      await db().collection(ACTIVITY_COLLECTION).countDocuments({
        teamId: s.teamId,
        operation: 'job',
        outcome: 'ok',
      }),
    ).toBe(0)
  })

  test('with the flag off the worker claims nothing', async () => {
    const s = setup()

    await activeInstance(s)
    s.clock.at += 61_000
    const stop = startPlatformWork(
      {
        manifest: () => manifest,
        instance: instanceOf,
        run: async () => {
          s.probe.runs++
        },
        now: () => s.clock.at,
      },
      () => false,
      10,
    )

    await new Promise((resolve) => setTimeout(resolve, 60))
    stop()
    expect(s.probe.runs).toBe(0)
    expect(await row(s)).toMatchObject({ state: 'idle' })
  })
})

describe('events', () => {
  test('delivers an opaque reference to a re-authorized listener, once per event id', async () => {
    const s = setup()
    const gen = { pluginId: FIXTURE_ID, instanceId: 'main', generation: 0 }

    await activeInstance(s)
    const first = event(s, { source: gen, id: 'e1' })

    expect(await s.events.publish(first)).toMatchObject({ status: 'delivered', delivered: 1 })
    expect(await s.events.publish(first)).toEqual({ status: 'duplicate' })
    expect(s.probe.delivered).toEqual(['note_1:1'])
  })

  test('a holder without a grant, another team, another instance and bad shapes get nothing', async () => {
    const s = setup()
    const other = setup()
    const gen = { pluginId: FIXTURE_ID, instanceId: 'main', generation: 0 }

    await activeInstance(s)
    await activeInstance(other)
    expect(await s.events.publish(event(s, { source: gen, holderId: 'stranger' }))).toMatchObject({
      delivered: 0,
      refused: 1,
    })
    expect(
      await s.events.publish(event(s, { source: { ...gen, instanceId: 'second' } })),
    ).toMatchObject({ status: 'refused' })
    expect(
      await s.events.publish(event(s, { source: gen, ref: 'has space and body' })),
    ).toMatchObject({ reason: 'invalid_input' })
    expect(await s.events.publish(event(s, { source: gen, v: 2 }))).toMatchObject({
      reason: 'invalid_input',
    })
    expect(
      await s.events.publish(event(s, { source: gen, name: `${FIXTURE_ID}.other` })),
    ).toMatchObject({ reason: 'not_declared' })
    expect(s.probe.delivered).toEqual([])
    await other.events.publish(event(other, { source: gen }))
    expect(other.probe.delivered).toEqual(['note_1:1'])
    expect(s.probe.delivered).toEqual([])
    const shared = createEvents({
      manifest: () => manifest,
      instance: instanceOf,
      decide: async () => ({ allow: true, reason: 'allowed' }),
    })

    shared.subscribe({
      key: other.key,
      generation: 0,
      name: EVENT,
      deliver: async () => {
        other.probe.delivered.push('leak')
      },
    })
    expect(await shared.publish(event(s, { source: gen }))).toMatchObject({ delivered: 0 })
    expect(other.probe.delivered).not.toContain('leak')
  })

  test('a chain past the limit is refused', async () => {
    const s = setup()
    const gen = { pluginId: FIXTURE_ID, instanceId: 'main', generation: 0 }

    await activeInstance(s)
    expect(await s.events.publish(event(s, { source: gen, depth: 3 }))).toMatchObject({
      status: 'delivered',
    })
    expect(await s.events.publish(event(s, { source: gen, depth: 4 }))).toMatchObject({
      reason: 'chain_limit',
    })
  })
})
