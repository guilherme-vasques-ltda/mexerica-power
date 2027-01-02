import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { agentConversations } from '@/lib/agent/db'
import { canOpenDevice, deviceAccess } from '@/lib/agent/devices/box-access'
import { agentDevices, getAgentDevice, setupAgentDeviceIndexes } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'

import { cloudMachines } from '../box-drivers/machines'

import { LIMITS, cloudBench } from './bench.fixture'
import { cloudBase, createCloudBase, hasCloudBase } from './base'
import { baseWork } from './base-work'
import { endCloudWork, startCloudComputer } from './computer'
import { placeInCloud, wakeCloudComputer } from './place'
import { cloudWorkSpans, openSpanOf } from './spans'
import { sweepCloudWork } from './sweep'

const DAY = 24 * 60

describe.skipIf(!process.env.TEST_MONGODB_URI)('the base computer with MongoDB', () => {
  let bench = cloudBench()
  let person = { teamId: '', userId: '' }

  const sweep = () => sweepCloudWork(bench.deps)
  const read = () => cloudBase(person, bench.deps)
  const rowOf = async () => {
    const row = await bench.machines.findByWork(baseWork(person.userId))

    if (!row?.machineId || !row.deviceId) throw new Error('not there')

    return { ...row, machineId: row.machineId, deviceId: row.deviceId }
  }
  /** What a start leaves running behind the answer. */
  const until = async (done: () => Promise<unknown>) => {
    for (let tries = 0; tries < 400; tries += 1) {
      if (await done()) return
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('It did not happen')
  }
  const ready = () =>
    until(async () => {
      const base = await read()

      return base?.state === 'on' && !base.starting
    })
  const create = async () => {
    await createCloudBase(person, 'Base', bench.deps)
    await ready()

    return rowOf()
  }
  const asleep = async () => {
    bench.pass(11)
    await sweep()
    expect((await read())?.state).toBe('asleep')
    // Its files stay on it: none were packed, so none failed to be.
    expect((await rowOf()).saved).toBeUndefined()
    expect((await rowOf()).unkept).toBeUndefined()
  }

  beforeAll(async () => {
    await connectDb()
    await setupAgentDeviceIndexes()
  })
  beforeEach(async () => {
    await cloudMachines().deleteMany({})
    await cloudWorkSpans().deleteMany({})
    bench = cloudBench()
    person = { teamId: `team-${randomUUID()}`, userId: `user-${randomUUID()}` }
    bench.limits.set(person.teamId, LIMITS)
  })
  afterAll(async () => {
    await closeDb()
  })

  test('points to the last Task on it, where its files are seen', async () => {
    const row = await create()
    const on = { userId: person.userId, runtimeId: `local_${person.userId}_${row.deviceId}` }

    await agentConversations().insertMany([
      { ...on, sessionId: randomUUID(), lastActiveAt: new Date(1_000) },
      { ...on, sessionId: 'the-last', lastActiveAt: new Date(2_000) },
    ] as never)
    expect(await read()).toMatchObject({
      lastTaskId: 'the-last',
      usedAt: new Date(2_000).toISOString(),
    })
  })

  test('is made only when asked, with the name given, and a second one is refused', async () => {
    expect(await read()).toBeUndefined()
    expect(await hasCloudBase(person.userId)).toBe(false)
    const row = await create()

    expect(await hasCloudBase(person.userId)).toBe(true)

    expect(await read()).toMatchObject({ name: 'Base', state: 'on', deviceId: row.deviceId })
    await expect(createCloudBase(person, 'Other', bench.deps)).rejects.toMatchObject({
      code: 'cloud_base_exists',
    })
    const elsewhere = { ...person, teamId: `team-${randomUUID()}` }

    bench.limits.set(elsewhere.teamId, LIMITS)
    await expect(createCloudBase(elsewhere, 'Other', bench.deps)).rejects.toMatchObject({
      code: 'cloud_base_exists',
    })
    expect(await cloudBase(elsewhere, bench.deps)).toBeUndefined()
    expect(bench.api.sandboxes.size).toBe(1)
  })

  test('two requests at once make one', async () => {
    const answers = await Promise.allSettled([
      createCloudBase(person, 'One', bench.deps),
      createCloudBase(person, 'Two', bench.deps),
    ])

    expect(answers.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    await ready()
    expect(bench.api.sandboxes.size).toBe(1)
  })

  test('with no hours nothing is left behind, and it can be asked for later', async () => {
    bench.limits.set(person.teamId, { ...LIMITS, teamSeconds: 0 })
    await expect(createCloudBase(person, 'Base', bench.deps)).rejects.toMatchObject({
      code: 'box_unavailable',
    })
    expect(await read()).toBeUndefined()
    bench.limits.set(person.teamId, LIMITS)
    await create()
  })

  test('one whose first start failed says so and is asked for again', async () => {
    bench.holdJoins(true)
    await createCloudBase(person, 'Base', bench.deps)
    await until(async () => (await read())?.failed)
    expect(bench.api.sandboxes.size).toBe(0)
    bench.holdJoins(false)
    await create()
  })

  test('work handed over does not end it: it sleeps with its disk and wakes for a message', async () => {
    const row = await create()

    bench.delivered.add(row.deviceId)
    await sweep()
    expect((await read())?.state).toBe('on')
    await asleep()
    expect(await rowOf()).toMatchObject({ machineId: row.machineId })
    expect((await rowOf()).saved).toBeUndefined()
    const device = await getAgentDevice(person.userId, row.deviceId)

    if (!device) throw new Error('no device')
    expect(await wakeCloudComputer(device, bench.deps, bench.now())).toBe(true)
    await ready()
    expect((await rowOf()).machineId).toBe(row.machineId)
  })

  test('a Task sent to the cloud never lands on it, nor becomes one', async () => {
    const row = await create()
    const workId = randomUUID()
    const placed = await placeInCloud({ ...person, workId }, bench.deps)

    expect(placed.runtimeId).not.toContain(row.deviceId)
    const started = await startCloudComputer({ ...person, workId }, bench.deps)

    if ('refused' in started) throw new Error(started.refused)
    await started.done
    expect((await bench.machines.findByWork(workId))?.machineId).not.toBe(row.machineId)
    expect((await read())?.deviceId).toBe(row.deviceId)
  })

  test('asleep for ten days, it is turned on and put back to sleep at once', async () => {
    const row = await create()

    await asleep()
    const before = (await read())?.hours

    bench.pass(10 * DAY - 5)
    await sweep()
    expect(await openSpanOf(row._id)).toBeNull()
    bench.pass(10)
    await sweep()
    await ready()
    // It connected, which counts as a use, some time after it was asked for.
    await cloudWorkSpans().updateOne(
      { cloudMachineId: row._id, open: true },
      { $set: { from: new Date(bench.now().getTime() - 20_000) } },
    )
    bench.pass(1)
    await sweep()
    expect((await read())?.state).toBe('asleep')
    expect((await rowOf()).machineId).toBe(row.machineId)
    // What it took counts as its own time on.
    expect((await read())?.hours).toBeGreaterThan(before ?? 0)
    // Its days start again.
    bench.pass(9 * DAY)
    await sweep()
    expect(await openSpanOf(row._id)).toBeNull()
  })

  test('turned on to keep its disk, it stays on for a message that came meanwhile', async () => {
    const row = await create()

    await asleep()
    bench.pass(10 * DAY + 5)
    await sweep()
    await ready()
    bench.working.add(row.deviceId)
    bench.pass(1)
    await sweep()
    expect((await read())?.state).toBe('on')
    // Answered, it waits its ten minutes like after any other use.
    bench.working.delete(row.deviceId)
    bench.online.set(`${person.userId}/${row.deviceId}`, bench.now().getTime())
    bench.pass(1)
    await sweep()
    expect((await read())?.state).toBe('on')
  })

  test('with no hours to keep it, its person is told once and it is never deleted', async () => {
    const row = await create()

    await asleep()
    bench.limits.set(person.teamId, { ...LIMITS, teamSeconds: 0 })
    bench.pass(10 * DAY + 5)
    await sweep()
    expect(bench.atRisk).toEqual([])
    bench.pass(DAY + 5)
    await sweep()
    await sweep()
    expect(bench.atRisk).toEqual([person.userId])
    expect((await read())?.atRisk).toBeDefined()
    bench.pass(60 * DAY)
    await sweep()
    expect(bench.api.sandboxes.has(row.machineId)).toBe(true)
    expect(bench.atRisk).toHaveLength(1)
    // The notices of a Task's own computer are not for it.
    expect(bench.told).toEqual([])
  })

  test('a provider that fails is asked again after an hour, not each minute, and keeps it', async () => {
    const row = await create()

    await asleep()
    bench.pass(10 * DAY + 5)
    bench.holdJoins(true)
    await sweep()
    await until(async () => !(await openSpanOf(row._id)))
    const spans = () => cloudWorkSpans().countDocuments({ cloudMachineId: row._id })
    const before = await spans()

    bench.pass(2)
    await sweep()
    expect(await spans()).toBe(before)
    // It failed to start, but it has files: asking for a new one is refused.
    expect((await read())?.failed).toBe(true)
    await expect(createCloudBase(person, 'New', bench.deps)).rejects.toMatchObject({
      code: 'cloud_base_exists',
    })
    bench.holdJoins(false)
    bench.pass(60)
    await sweep()
    await ready()
    expect((await rowOf()).machineId).toBe(row.machineId)
  })

  test('a provider that always fails is given up after a few tries, with one notice', async () => {
    const row = await create()

    await asleep()
    bench.holdJoins(true)
    const spans = () => cloudWorkSpans().countDocuments({ cloudMachineId: row._id })
    const before = await spans()

    bench.pass(10 * DAY)
    for (let hour = 0; hour < 50 * 24; hour += 1) {
      bench.pass(60)
      await sweep()
      await until(async () => !(await openSpanOf(row._id)))
    }
    expect((await spans()) - before).toBe(4)
    expect(bench.atRisk).toEqual([person.userId])
    expect(bench.api.sandboxes.has(row.machineId)).toBe(true)
    // Its person's own message still starts it.
    bench.holdJoins(false)
    const device = await getAgentDevice(person.userId, row.deviceId)

    if (!device) throw new Error('no device')
    expect(await wakeCloudComputer(device, bench.deps, bench.now())).toBe(true)
    await ready()
  }, 60_000)

  test('nobody else of the team uses it, even named in a grant', async () => {
    const row = await create()
    const device = await getAgentDevice(person.userId, row.deviceId)

    if (!device) throw new Error('no device')
    const shared = {
      ...device,
      access: [{ teamId: person.teamId, everyone: true, userIds: ['mate'], managerIds: ['mate'] }],
    }

    expect(deviceAccess(shared, 'mate', person.teamId)).toBeNull()
    expect(deviceAccess(shared, person.userId, person.teamId)).toBe('owner')
    const open = (actor: string) =>
      canOpenDevice(person.userId, row.deviceId, actor, person.teamId, async () => shared)

    expect(await open('mate')).toBe(false)
    expect(await open(person.userId)).toBe(true)
  })

  test('who left its team still sees it, from any team, to remove it', async () => {
    const row = await create()
    const elsewhere = { ...person, teamId: `team-${randomUUID()}` }

    expect(await cloudBase(elsewhere, bench.deps)).toBeUndefined()
    bench.outside.add(person.userId)
    expect(await cloudBase(elsewhere, bench.deps)).toMatchObject({
      left: true,
      deviceId: row.deviceId,
    })
  })

  test('removed by its person, its machine and its record go, and another can be made', async () => {
    const row = await create()

    await endCloudWork({ ...person, workId: baseWork(person.userId) }, bench.deps)
    expect(bench.api.sandboxes.has(row.machineId)).toBe(false)
    expect(await agentDevices().countDocuments({ userId: person.userId })).toBe(0)
    expect(await read()).toBeUndefined()
    await create()
  })
})
