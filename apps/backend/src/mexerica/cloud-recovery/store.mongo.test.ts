import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { closeDb, connectDb, db } from '@/lib/db'

import { CLOUD_RECOVERY_STATE, recoveryState, releaseStoppedRecovery } from './store'

import type { CatalogEntry, RestoreRecord } from './ports'

const used: string[] = []
const team = () => {
  const id = randomUUID()

  used.push(id)

  return id
}

const receipt = (teamId: string): RestoreRecord => ({
  teamId,
  restoreId: 'test-restore',
  artifactId: 'test-artifact',
  from: { machineId: 'test-source', generation: 1 },
  target: { machineId: 'test-target', generation: 2 },
  step: 'fenced',
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('durable cloud recovery state', () => {
  beforeAll(async () => connectDb())
  afterAll(async () => closeDb())
  afterEach(async () => {
    const ids = used.splice(0)

    await db()
      .collection<{ _id: string }>(CLOUD_RECOVERY_STATE)
      .deleteMany({ _id: { $in: ids.map((id) => new RegExp(`^${id}/`)) } })
  })

  test('survives a process exiting while holding the lock, without taking over by elapsed time', async () => {
    const teamId = team()
    const record = receipt(teamId)
    const entry: CatalogEntry = {
      teamId,
      artifactId: record.artifactId,
      source: record.from,
      imageVersion: 'test-image',
      sha256: 'a'.repeat(64),
      bytes: 100,
      createdAt: new Date(),
    }
    const { createdAt, ...copy } = entry
    const child = Bun.spawn(
      [
        process.execPath,
        '--no-env-file',
        '-e',
        `
          import { connectDb } from '@/lib/db'
          import { recoveryState } from './store'
          await connectDb()
          const state = recoveryState('stopped-test-writer')
          await state.withTeamLock(${JSON.stringify(teamId)}, async () => {
            await state.catalog.add({ ...${JSON.stringify(copy)}, createdAt: new Date(${createdAt.getTime()}) })
            await state.journal.save(${JSON.stringify(record)})
            process.exit(72)
          })
        `,
      ],
      {
        cwd: import.meta.dir,
        env: {
          MONGODB_URI: process.env.TEST_MONGODB_URI,
          MONGODB_DB: db().databaseName,
        },
        stdout: 'ignore',
        stderr: 'pipe',
      },
    )

    expect(await child.exited).toBe(72)
    const restarted = recoveryState('restarted-test-writer')

    expect(await restarted.catalog.find(teamId, entry.artifactId)).toEqual(entry)
    expect(await restarted.journal.get(teamId, record.restoreId)).toEqual(record)
    expect(await restarted.catalog.find(team(), entry.artifactId)).toBeNull()
    await expect(restarted.withTeamLock(teamId, async () => null)).rejects.toMatchObject({
      code: 'recovery_busy',
    })
    expect(await releaseStoppedRecovery(teamId, async () => false)).toBe(false)
    expect(
      await releaseStoppedRecovery(
        teamId,
        async ({ runnerId }) => runnerId === 'stopped-test-writer',
      ),
    ).toBe(true)
    await restarted.withTeamLock(teamId, async () => {
      await restarted.journal.save({ ...record, step: 'restored' })
      await restarted.journal.save({ ...record, step: 'ready' })
      await restarted.journal.save(record)
    })
    expect(await restarted.catalog.find(teamId, entry.artifactId)).toEqual(entry)
    expect(await restarted.journal.get(teamId, record.restoreId)).toEqual({
      ...record,
      step: 'ready',
    })
  })

  test('serializes runners for one team without blocking another team', async () => {
    const teamId = team()
    const first = recoveryState('first')
    const second = recoveryState('second')
    const entered = Promise.withResolvers<void>()
    const done = Promise.withResolvers<void>()
    const holding = first.withTeamLock(teamId, async () => {
      entered.resolve()
      await done.promise
    })

    try {
      await entered.promise
      await expect(second.withTeamLock(teamId, async () => 'second')).rejects.toMatchObject({
        code: 'recovery_busy',
      })
      expect(await second.withTeamLock(team(), async () => 'other team')).toBe('other team')
    } finally {
      done.resolve()
      await holding
    }
    expect(await second.withTeamLock(teamId, async () => 'second')).toBe('second')
  })

  test('will not replace evidence, retarget a restore, or skip a step', async () => {
    const state = recoveryState('test-writer')
    const record = receipt(team())

    await expect(state.journal.save({ ...record, step: 'restored' })).rejects.toMatchObject({
      code: 'restore_conflict',
    })
    await state.journal.save(record)
    await expect(state.journal.save({ ...record, step: 'ready' })).rejects.toMatchObject({
      code: 'restore_conflict',
    })
    await expect(
      state.journal.save({ ...record, artifactId: 'other-artifact', step: 'restored' }),
    ).rejects.toMatchObject({ code: 'restore_conflict' })
    await expect(
      state.journal.save({ ...record, target: { ...record.target, generation: 3 } }),
    ).rejects.toMatchObject({ code: 'restore_conflict' })
    expect(await state.journal.get(record.teamId, record.restoreId)).toEqual(record)
  })
})
