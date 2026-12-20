import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { cloudMachines, mongoCloudMachineStore } from './machines'

import type { CloudMachine } from './machines'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const teamId = `team-${randomUUID()}`
const now = new Date('2026-12-20T12:00:00Z')

const machine = (id: string, overrides: Partial<CloudMachine> = {}): CloudMachine => ({
  _id: `${teamId}-${id}`,
  teamId,
  provider: 'fake',
  machineId: id,
  userId: 'u1',
  createdBy: 'u1',
  ephemeral: false,
  createdAt: now,
  ...overrides,
})

describe.skipIf(!mongoEnabled)('cloud machine records with MongoDB', () => {
  const store = mongoCloudMachineStore()

  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await cloudMachines().deleteMany({ teamId })
    await closeDb()
  })

  test('keeps a machine, links its computer once and removes it', async () => {
    await store.insert(machine('a'))
    expect(await store.setDevice(`${teamId}-a`, 'u2', 'd1')).toBe(false)
    expect(await store.setDevice(`${teamId}-a`, 'u1', 'd1')).toBe(true)
    expect(await store.setDevice(`${teamId}-a`, 'u1', 'd2')).toBe(false)
    expect((await store.findByDevice('u1', 'd1'))?.machineId).toBe('a')
    await store.remove(`${teamId}-a`)
    expect(await store.findByDevice('u1', 'd1')).toBeNull()
  })

  test('marks a machine ending once, returns it as it is now and refuses its join', async () => {
    await store.insert(machine('b'))
    const first = await store.markEnding(`${teamId}-b`, now)
    const again = await store.markEnding(`${teamId}-b`, new Date(now.getTime() + 1000))

    expect(first?.endingAt).toEqual(now)
    expect(again?.endingAt).toEqual(now)
    expect(await store.setDevice(`${teamId}-b`, 'u1', 'd3')).toBe(false)
    expect(await store.markEnding(`${teamId}-none`, now)).toBeNull()
    await store.remove(`${teamId}-b`)
  })

  test('lists the due machines page by page and leaves lasting ones', async () => {
    await store.insert(machine('late', { ephemeral: true, expiresAt: new Date(now.getTime() - 1) }))
    await store.insert(
      machine('early', { ephemeral: true, expiresAt: new Date(now.getTime() - 60_000) }),
    )
    await store.insert(
      machine('future', { ephemeral: true, expiresAt: new Date(now.getTime() + 60_000) }),
    )
    await store.insert(machine('lasting'))

    await store.insert(machine('ending'))
    await store.markEnding(`${teamId}-ending`, now)
    const mine = async (after?: string) =>
      (await store.listDue(now, 2, after)).filter((row) => row.teamId === teamId)
    const page = await mine()
    const next = await mine(page.at(-1)?._id)

    expect([...page, ...next].map((row) => row.machineId)).toEqual(['early', 'ending', 'late'])
    expect(await store.listTeam(teamId)).toHaveLength(5)
  })
})
