import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { boxesWithoutTeam } from './boxes-without-team'
import { DAY, ago, col, seedTeam } from './team-data/origin/fixtures'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const run = randomUUID()
const id = (name: string) => `${run}-${name}`

describe.skipIf(!mongoEnabled)('Boxes without a team with MongoDB', () => {
  let live = ''
  let deleted = ''
  const missing = new ObjectId().toHexString()

  const seedBox = (name: string, box: Record<string, unknown>) =>
    col('agent_devices').insertOne({
      userId: run,
      deviceId: id(name),
      box: { provider: 'instabox', ...box },
    })
  const mine = async (...args: Parameters<typeof boxesWithoutTeam>) =>
    (await boxesWithoutTeam(...args)).filter((box) =>
      `${box.deviceId ?? ''}${box.machineId ?? ''}`.includes(run),
    )

  beforeAll(async () => {
    await connectDb()
    live = (await seedTeam(new ObjectId())).toHexString()
    deleted = (await seedTeam(new ObjectId(), ago(5))).toHexString()
    await seedBox('live', { teamId: live, sandboxId: id('m-live') })
    await seedBox('on', { teamId: deleted, sandboxId: id('m-on') })
    await seedBox('ordered', { teamId: deleted })
    await seedBox('gone', { teamId: missing, sandboxId: id('m-gone') })
    await seedBox('theirs', { teamId: deleted, sandboxId: id('m-theirs'), accountId: 'a1' })
    await seedBox('pod', { teamId: deleted, provider: 'k8s' })
    await col('mexerica_box_departures').insertOne({
      _id: id('left') as never,
      userId: run,
      deviceId: id('left'),
      teamId: deleted,
      box: { provider: 'instabox', teamId: deleted, sandboxId: id('m-left') },
    })
    await col('mexerica_cloud_machines').insertOne({
      _id: id('other') as never,
      teamId: deleted,
      provider: 'fake',
      machineId: id('m-other'),
    })
    await col('mexerica_origin_erasure_jobs').insertOne({
      _id: id('job') as never,
      kind: 'team',
      identity: deleted,
      state: 'discover',
      hold: { reason: 'retry', detail: 'vault_box_in_use' },
    })
  })

  afterAll(async () => {
    await col('agent_devices').deleteMany({ userId: run })
    await col('mexerica_box_departures').deleteMany({ userId: run })
    await col('mexerica_cloud_machines').deleteMany({ _id: id('other') as never })
    await col('mexerica_origin_erasure_jobs').deleteMany({ _id: id('job') as never })
    await col('teams').deleteMany({
      _id: { $in: [new ObjectId(live), new ObjectId(deleted)] } as never,
    })
    await closeDb()
  })

  test('lists each one once with its state, and none of a live team', async () => {
    const machine = (name: string, state: string, metadata: Record<string, string> = {}) => ({
      sandboxId: id(name),
      state,
      metadata,
    })
    const boxes = await mine([
      machine('m-live', 'running', { teamId: live, deviceId: id('live') }),
      machine('m-on', 'running', { teamId: deleted, deviceId: id('on') }),
      machine('m-ordered', 'running', { teamId: deleted, deviceId: id('ordered') }),
      machine('m-left', 'suspended', { teamId: deleted, deviceId: id('left') }),
      machine('m-lost', 'running', { teamId: missing, deviceId: id('lost') }),
      machine('m-plain', 'running'),
    ])
    const seen = boxes.map(({ source, team, state, deviceId, machineId }) =>
      [source, team, state, (deviceId ?? machineId)!.slice(run.length + 1)].join(' '),
    )

    expect(seen).toHaveLength(8)
    expect(new Set(seen)).toEqual(
      new Set([
        'cloud-machine deleted unknown m-other',
        'computer deleted running on',
        'computer deleted running ordered',
        'computer deleted unknown theirs',
        'computer missing not-listed gone',
        'deleted-box deleted suspended left',
        'provider missing running lost',
        'provider unlabelled running m-plain',
      ]),
    )
    expect(boxes.find((box) => box.deviceId === id('on'))).toMatchObject({
      deletedAt: ago(5),
      erasureDueAt: new Date(ago(5).getTime() + 30 * DAY),
      erasure: 'discover: retry: vault_box_in_use',
    })
  })

  test('without a server account it still lists what is recorded', async () => {
    const boxes = await mine()

    expect(boxes).toHaveLength(6)
    expect(new Set(boxes.map((box) => box.state))).toEqual(new Set(['unknown']))
  })
})
