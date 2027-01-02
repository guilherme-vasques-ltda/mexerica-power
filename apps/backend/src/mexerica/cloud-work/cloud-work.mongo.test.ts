import { randomUUID } from 'node:crypto'

import { runCommand } from '@mexerica/sandbox'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'

import { cloudMachines } from '../box-drivers/machines'
import { endCloudMachine, endCloudMachines } from '../box-drivers/lifecycle'

import { boatBinding } from '../sandbox/boat'
import { CLOUD_MACHINES_TEAM_DATA } from '../team-data/cloud-machines-data'

import { LIMITS, cloudBench } from './bench.fixture'
import { cloudAvailability } from './availability'
import { sleepCloudComputer, startCloudComputer } from './computer'
import { cloudWorkReport } from './report'
import { CLOUD_WORK_SPANS, cloudWorkSpans, openSpanOf, secondsSince, spansSince } from './spans'
import { sweepCloudWork } from './sweep'

import type { CloudWorkOwner } from './computer'
import type { CloudWorkSpan } from './spans'

const EPOCH = new Date(0)
const owner = (teamId: string, userId = `user-${teamId}`): CloudWorkOwner => ({
  workId: `work-${randomUUID()}`,
  teamId,
  userId,
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('cloud work with MongoDB', () => {
  let bench = cloudBench()
  let team = ''

  const start = async (work: CloudWorkOwner) => {
    const answer = await startCloudComputer(work, bench.deps)

    if ('refused' in answer) throw new Error(answer.refused)
    expect(await answer.done).toBe(true)
    const row = await bench.machines.findByWork(work.workId)

    if (!row?.machineId || !row.deviceId) throw new Error('not recorded')

    return { ...row, machineId: row.machineId, deviceId: row.deviceId }
  }
  const sweep = () => sweepCloudWork(bench.deps)
  const secondsOf = async (teamId: string) =>
    (await spansSince(EPOCH, teamId)).reduce((sum, span) => sum + secondsSince(span, EPOCH), 0)

  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(async () => {
    await cloudMachines().deleteMany({})
    await db().collection<CloudWorkSpan>(CLOUD_WORK_SPANS).deleteMany({})
    bench = cloudBench()
    team = `team-${randomUUID()}`
    bench.limits.set(team, LIMITS)
  })
  afterEach(async () => {
    await cloudMachines().deleteMany({})
    await agentDevices().deleteMany({ cloudWork: { $exists: true } })
  })
  afterAll(async () => {
    await closeDb()
  })

  test('a Boat SDK command uses one live reservation, then closing it leaves the work in place', async () => {
    const work = owner(team)
    const row = await start(work)
    const device = await agentDevices().findOne({ deviceId: row.deviceId })

    if (!device) throw new Error('no device')
    const deps = {
      member: bench.deps.isMember,
      limits: (id: string) => bench.deps.limits(id, bench.now()),
      now: bench.now,
      machine: bench.machines.findByWork,
      span: openSpanOf,
    }
    const id = await boatBinding(device, team, deps)
    const answer = await runCommand({ id, provider: 'boat' }, 'pwd', 1000, async () => ({
      status: 'ok',
      result: { stdout: '/home', stderr: '', exitCode: 0 },
    }))

    expect(answer.status).toBe('ok')
    expect(bench.api.server.hostRunning(row.machineId)).toBe(true)
    expect(await boatBinding(device, team, deps)).toBe(id)
    await sleepCloudComputer(row, bench.deps)
    await expect(boatBinding(device, team, deps)).rejects.toMatchObject({ status: 404 })
    expect(bench.on()).toBe(0)
  })

  test('with the switch off nothing is recorded, ordered or asked of the provider', async () => {
    bench.limits.clear()

    expect(await startCloudComputer(owner(team), bench.deps)).toEqual({ refused: 'off' })
    expect(bench.api.calls).toEqual([])
    expect(await cloudMachines().countDocuments()).toBe(0)
  })

  test('20 of 20 jobs finish: a server lost halfway, hours used up and one forgotten on', async () => {
    let finished = 0

    bench.limits.set(team, { ...LIMITS, teamSeconds: 100 * 3_600 })
    for (let job = 0; job < 20; job += 1) {
      const work = owner(team)

      // Every fourth job, the server stops while its computer is being made.
      if (job % 4 === 1) {
        bench.holdJoins(true)
        bench.deps.wait = () => new Promise(() => undefined)
        const lost = await startCloudComputer(work, bench.deps)

        if ('refused' in lost) throw new Error(lost.refused)
        await Bun.sleep(20)
        bench.holdJoins(false)
        bench.deps.wait = () => Bun.sleep(2)
        bench.pass(26)
        await sweep()
      }
      const row = await start(work)

      bench.api.sandboxes.get(row.machineId)!.order.file = `result-${String(job)}`
      bench.working.add(row.deviceId)
      bench.pass(12)
      await sweep()
      expect(bench.api.server.machineState(row.machineId)).toBe('running')

      // Every fourth job, the month's hours end in the middle of it and come back later.
      if (job % 4 === 2) {
        bench.limits.set(team, { ...LIMITS, teamSeconds: 0 })
        bench.pass(17)
        await sweep()
        expect(bench.api.server.machineState(row.machineId)).toBe('paused')
        bench.limits.set(team, { ...LIMITS, teamSeconds: 100 * 3_600 })
        expect((await start(work)).machineId).toBe(row.machineId)
      }
      // Every fourth job, the computer is left on with nothing here counting it.
      if (job % 4 === 3) {
        await db()
          .collection<CloudWorkSpan>(CLOUD_WORK_SPANS)
          .deleteMany({ cloudMachineId: row._id })
        await sweep()
        expect(bench.api.server.machineState(row.machineId)).toBe('paused')
        expect((await start(work)).machineId).toBe(row.machineId)
      }
      bench.working.delete(row.deviceId)
      bench.pass(11)
      await sweep()
      expect(bench.api.server.machineState(row.machineId)).toBe('paused')
      expect(bench.api.sandboxes.get(row.machineId)?.order.file).toBe(`result-${String(job)}`)
      await endCloudMachine(bench.deps.lifecycle, row)
      finished += 1
    }

    expect(finished).toBe(20)
    expect(bench.api.sandboxes.size).toBe(0)
    expect(await cloudMachines().countDocuments()).toBe(0)
    expect((await spansSince(EPOCH, team)).every((span) => span.to)).toBe(true)
  })

  test('asked ten times at once, one computer is ordered and every caller gets it', async () => {
    const work = owner(team)
    const answers = await Promise.all(
      Array.from({ length: 10 }, () => startCloudComputer(work, bench.deps)),
    )

    for (const answer of answers) expect('done' in answer && (await answer.done)).toBe(true)
    expect(bench.api.starts()).toBe(1)
    expect(await cloudMachines().countDocuments()).toBe(1)
  })

  test('the limit of computers at once holds for starts made together, per team', async () => {
    const other = `team-${randomUUID()}`

    bench.limits.set(other, LIMITS)
    const answers = await Promise.all(
      Array.from({ length: 6 }, () => startCloudComputer(owner(team), bench.deps)),
    )

    await Promise.all(answers.map((answer) => 'done' in answer && answer.done))
    expect(answers.filter((answer) => 'done' in answer)).toHaveLength(2)
    expect(
      answers.filter((answer) => 'refused' in answer && answer.refused === 'busy'),
    ).toHaveLength(4)
    expect(await cloudMachines().countDocuments()).toBe(2)
    await start(owner(other))
    expect(bench.on()).toBe(3)
  })

  test('a team never uses more than its hours, even with this server away', async () => {
    bench.limits.set(team, { ...LIMITS, teamSeconds: 40 * 60 })
    const row = await start(owner(team))

    bench.working.add(row.deviceId)
    expect(bench.api.sandboxes.get(row.machineId)?.ttlSeconds).toBe(30 * 60)
    bench.pass(20)
    await sweep()
    expect(bench.api.sandboxes.get(row.machineId)?.ttlSeconds).toBeLessThanOrEqual(40 * 60)
    expect(await secondsOf(team)).toBe(40 * 60)

    bench.pass(60)
    bench.providerStops(row.machineId)
    await sweep()
    expect(await secondsOf(team)).toBe(40 * 60)
    expect(await startCloudComputer(owner(team), bench.deps)).toEqual({ refused: 'no_hours' })
    expect(await cloudMachines().countDocuments()).toBe(1)
  })

  test('the daily spending limit counts every team together', async () => {
    const other = `team-${randomUUID()}`
    const limits = { ...LIMITS, dailyMicros: 500 }

    bench.limits.set(team, limits)
    bench.limits.set(other, limits)
    await start(owner(team))

    expect(await startCloudComputer(owner(other), bench.deps)).toEqual({ refused: 'server_limit' })
    bench.pass(24 * 60)
    await sweep()
    expect('done' in (await startCloudComputer(owner(other), bench.deps))).toBe(true)
  })

  test('asleep it counts nothing, and it wakes as the same machine', async () => {
    const work = owner(team)
    const row = await start(work)

    bench.pass(11)
    await sweep()
    const used = await secondsOf(team)

    expect(used).toBe(11 * 60)
    expect(bench.online.size).toBe(0)
    bench.pass(600)
    await sweep()
    expect(await secondsOf(team)).toBe(used)
    expect((await start(work)).machineId).toBe(row.machineId)
  })

  test('a message that arrives while it goes to sleep wakes it again', async () => {
    const row = await start(owner(team))

    bench.deps.busy = async (_userId, _deviceId, since) => since !== undefined
    await sleepCloudComputer(row, bench.deps)
    for (let i = 0; i < 100 && !(await openSpanOf(row._id))?.readyAt; i += 1) await Bun.sleep(5)

    expect((await openSpanOf(row._id))?.readyAt).toBeDefined()
    expect(bench.api.server.hostRunning(row.machineId)).toBe(true)
  })

  test('turned off while one works, it is stopped and its disk kept', async () => {
    const row = await start(owner(team))

    bench.working.add(row.deviceId)
    bench.limits.clear()
    await sweep()

    expect(bench.api.server.machineState(row.machineId)).toBe('paused')
  })

  test('a computer that failed to start again keeps its machine and counts only what it ran', async () => {
    const work = owner(team)
    const row = await start(work)

    await sleepCloudComputer(row, bench.deps)
    bench.holdJoins(true)
    const answer = await startCloudComputer(work, bench.deps)

    expect('done' in answer && (await answer.done)).toBe(false)
    expect(bench.api.sandboxes.has(row.machineId)).toBe(true)
    expect(await openSpanOf(row._id)).toBeNull()
    bench.holdJoins(false)
    expect((await start(work)).machineId).toBe(row.machineId)
  })

  test('a provider that cannot answer never ends a count nor removes a machine', async () => {
    const row = await start(owner(team))

    for (let i = 0; i < 5; i += 1) bench.api.fail('GET /sandboxes', 500, 'http_500')
    bench.pass(11)
    await sweep().catch(() => undefined)

    expect(await openSpanOf(row._id)).not.toBeNull()
    expect(bench.api.sandboxes.has(row.machineId)).toBe(true)
  })

  test('another team or person cannot start, wake or learn of the work’s computer', async () => {
    const work = owner(team)
    const other = `team-${randomUUID()}`
    const row = await start(work)

    bench.limits.set(other, LIMITS)
    await sleepCloudComputer(row, bench.deps)
    const calls = bench.api.calls.length

    for (const stranger of [
      { ...work, teamId: other },
      { ...work, userId: 'someone-else' },
    ])
      expect(
        await startCloudComputer(stranger, bench.deps).catch(
          (error: { code: string }) => error.code,
        ),
      ).toBe('forbidden')
    expect(bench.api.calls).toHaveLength(calls)
  })

  test('one that cannot join is tried once per request, whatever waits for it', async () => {
    const work = owner(team)
    const row = await start(work)

    await sleepCloudComputer(row, bench.deps)
    bench.holdJoins(true)
    bench.deps.busy = async () => true
    bench.deps.wait = async () => undefined
    const before = bench.api.starts()
    const answer = await startCloudComputer(work, bench.deps)

    expect('done' in answer && (await answer.done)).toBe(false)
    await Bun.sleep(100)
    expect(bench.api.starts() - before).toBe(1)
    expect(await openSpanOf(row._id)).toBeNull()
  })

  test('two teams asking for the same new work at once: only one is let in', async () => {
    const other = `team-${randomUUID()}`

    bench.limits.set(team, { ...LIMITS, maxRunning: 50 })
    bench.limits.set(other, { ...LIMITS, maxRunning: 50 })
    for (let round = 0; round < 20; round += 1) {
      const work = owner(team)
      const asks = [work, { ...work, teamId: other, userId: 'stranger' }]
      const answers = await Promise.all(
        asks.map((ask) =>
          startCloudComputer(ask, bench.deps).then(
            (answer) => ('done' in answer ? 'in' : answer.refused),
            (error: { code: string }) => error.code,
          ),
        ),
      )

      expect(new Set(answers)).toEqual(new Set(['forbidden', 'in']))
    }
  })

  test('a forgotten one started while the sweep runs is left at work', async () => {
    const work = owner(team)
    const row = await start(work)
    const idle = await start(owner(team))
    const pause = bench.driver.pause!

    await cloudWorkSpans().deleteMany({ cloudMachineId: row._id })
    bench.pass(11)
    bench.driver.pause = async (machine) => {
      await pause(machine)
      if (machine.machineId !== idle.machineId) return
      bench.working.add(row.deviceId)
      await start(work)
    }
    await sweep()

    expect(bench.api.server.machineState(row.machineId)).toBe('running')
    expect((await openSpanOf(row._id))?.readyAt).toBeDefined()
  })

  test('one started again after the sweep listed it keeps its count', async () => {
    const work = owner(team)
    const row = await start(work)
    const list = bench.driver.listOwn!

    await sleepCloudComputer(row, bench.deps)
    bench.driver.listOwn = async () => {
      const listed = await list()

      await start(work)

      return listed
    }
    await sweep()

    expect(bench.api.server.machineState(row.machineId)).toBe('running')
    expect(await openSpanOf(row._id)).not.toBeNull()
  })

  test('one that joins as the sweep gives up on it is kept', async () => {
    const work = owner(team)

    bench.holdJoins(true)
    bench.deps.wait = () => new Promise(() => undefined)
    await startCloudComputer(work, bench.deps)
    await Bun.sleep(50)
    bench.pass(26)
    const row = (await bench.machines.findByWork(work.workId))!
    const mark = bench.machines.markUnjoinedEnding

    bench.machines.markUnjoinedEnding = async (id, now) => {
      await bench.machines.setDevice(id, row.userId, randomUUID())

      return mark(id, now)
    }
    await sweep()

    expect(bench.api.sandboxes.has(row.machineId!)).toBe(true)
    expect((await bench.machines.find(row._id))?.endingAt).toBeUndefined()
  })

  test('a provider that did not hear of the longer time is told again', async () => {
    const row = await start(owner(team))
    const extend = bench.driver.extend!
    let told = 0

    bench.working.add(row.deviceId)
    bench.pass(16)
    bench.driver.extend = async () => {
      throw new Error('down')
    }
    await sweep()
    bench.driver.extend = async (machine, until) => {
      told += 1
      await extend(machine, until)
    }
    bench.pass(1)
    await sweep()
    await sweep()

    expect(told).toBe(1)
  })

  test('one the provider stopped starts again for a message that waits', async () => {
    const row = await start(owner(team))

    bench.pass(30)
    bench.providerStops(row.machineId)
    bench.working.add(row.deviceId)
    await sweep()
    for (let i = 0; i < 100 && !(await openSpanOf(row._id))?.readyAt; i += 1) await Bun.sleep(5)

    expect(bench.api.server.machineState(row.machineId)).toBe('running')
  })

  test('a deleted team leaves no count; a deleted person stays out of the team’s', async () => {
    const erase = async (kind: 'eraseTeam' | 'eraseAccount', id: string, field: object) => {
      for (const entry of CLOUD_MACHINES_TEAM_DATA)
        if (entry.collection === CLOUD_WORK_SPANS) await entry[kind]?.(id)
        else
          await endCloudMachines(bench.deps.lifecycle, await cloudMachines().find(field).toArray())
    }
    const work = owner(team)

    await start(work)
    bench.pass(5)
    await erase('eraseAccount', work.userId, { userId: work.userId })
    expect(await cloudWorkSpans().countDocuments({ userId: work.userId })).toBe(0)
    expect(await secondsOf(team)).toBe(5 * 60)

    await start(owner(team))
    await erase('eraseTeam', team, { teamId: team })
    expect(await cloudWorkSpans().countDocuments({ teamId: team })).toBe(0)
  })

  test('what waits for a computer goes when it is there, not when its start failed', async () => {
    const work = owner(team)

    bench.holdJoins(true)
    const failed = await startCloudComputer(work, bench.deps)

    if ('refused' in failed) throw new Error(failed.refused)
    expect(await failed.done).toBe(false)
    expect(bench.arrived).toEqual([])
    bench.holdJoins(false)
    await start(work)
    expect(bench.arrived).toEqual([work.workId])
  })

  test('availability says why not, and never orders, wakes or records anything', async () => {
    const work = owner(team)
    const ask = (teamId = team, userId = work.userId) =>
      cloudAvailability({ teamId, userId }, bench.deps)

    expect(await ask()).toEqual({ available: true, hoursLeft: 20 })
    expect(bench.api.calls).toEqual([])
    expect(await cloudMachines().countDocuments()).toBe(0)
    expect(await cloudWorkSpans().countDocuments()).toBe(0)

    bench.outside.add('stranger')
    expect(await ask(team, 'stranger')).toEqual({ available: false, reason: 'off', hoursLeft: 0 })
    expect(await ask('other')).toEqual({ available: false, reason: 'off', hoursLeft: 0 })
    bench.limits.set('no-plan', { ...LIMITS, teamSeconds: 0 })
    expect(await ask('no-plan')).toEqual({ available: false, reason: 'no_plan', hoursLeft: 0 })

    bench.limits.set(team, { ...LIMITS, maxRunning: 1 })
    await start(work)
    expect(await ask()).toEqual({ available: false, reason: 'busy', hoursLeft: 19.5 })
    bench.limits.set(team, { ...LIMITS, dailyMicros: 500 })
    expect((await ask()).reason).toBe('busy')
    bench.limits.set(team, { ...LIMITS, teamSeconds: 31 * 60 })
    expect((await ask()).reason).toBe('no_hours')
  })

  test('someone who left the team starts nothing, and what they left on stops', async () => {
    const work = owner(team)
    const row = await start(work)

    bench.working.add(row.deviceId)
    bench.outside.add(work.userId)
    await sweep()

    expect(bench.api.server.machineState(row.machineId)).toBe('paused')
    expect(await openSpanOf(row._id)).toBeNull()
    expect(
      await startCloudComputer(work, bench.deps).catch((error: { code: string }) => error.code),
    ).toBe('forbidden')
  })

  test('the management area sees how many are on, for how long and the cost, up to now', async () => {
    const other = `team-${randomUUID()}`

    bench.limits.set(other, LIMITS)
    const row = await start(owner(team))

    await start(owner(other))
    bench.pass(12)
    await sleepCloudComputer(row, bench.deps)
    bench.pass(6)
    const report = await cloudWorkReport(bench.now())

    expect(report).toMatchObject({ enabled: false, on: 1, asleep: 1, month: { hours: 0.5 } })
    expect(report.today).toEqual({ hours: 0.5, micros: 500, limitMicros: null })
    expect(report.teams).toEqual([
      { id: other, on: 1, hours: 0.3, micros: 300 },
      { id: team, on: 0, hours: 0.2, micros: 200 },
    ])
    expect((await cloudWorkReport(new Date('2027-01-01T00:00:00Z'))).month.hours).toBe(0)
  })
})
