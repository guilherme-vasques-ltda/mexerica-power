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
    expect(await store.setDevice(`${teamId}-a`, 'd1')).toBe(true)
    expect(await store.setDevice(`${teamId}-a`, 'd2')).toBe(false)
    expect((await store.findByDevice('u1', 'd1'))?.machineId).toBe('a')
    await store.remove(`${teamId}-a`)
    expect(await store.findByDevice('u1', 'd1')).toBeNull()
  })

  test('lists the expired machines, oldest first, and leaves lasting ones', async () => {
    await store.insert(machine('late', { ephemeral: true, expiresAt: new Date(now.getTime() - 1) }))
    await store.insert(
      machine('early', { ephemeral: true, expiresAt: new Date(now.getTime() - 60_000) }),
    )
    await store.insert(
      machine('future', { ephemeral: true, expiresAt: new Date(now.getTime() + 60_000) }),
    )
    await store.insert(machine('lasting'))

    const expired = (await store.listExpired(now, 50)).filter((row) => row.teamId === teamId)

    expect(expired.map((row) => row.machineId)).toEqual(['early', 'late'])
    expect(await store.listTeam(teamId)).toHaveLength(4)
  })
})
