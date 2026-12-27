import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import { RecoveryError, requireIds, sameBinding } from './ports'

import type { CatalogEntry, RecoveryPorts, RestoreRecord } from './ports'

export const CLOUD_RECOVERY_STATE = 'mexerica_cloud_recovery_state'

type Hold = { teamId: string; runnerId: string; attemptId: string; startedAt: Date }
type RecoveryRow =
  | { _id: string; kind: 'copy'; entry: CatalogEntry }
  | { _id: string; kind: 'restore'; record: RestoreRecord }
  | { _id: string; kind: 'lock'; hold: Hold }

const rows = () => db().collection<RecoveryRow>(CLOUD_RECOVERY_STATE)
const durable = { writeConcern: { w: 'majority' as const } }
const duplicate = (error: unknown) => error instanceof MongoServerError && error.code === 11000
const steps = ['fenced', 'restored', 'ready'] as const

const key = (teamId: string, kind: RecoveryRow['kind'], id = '-') => {
  requireIds(teamId, id)

  return `${teamId}/${kind}/${id}`
}

const journal: RecoveryPorts['journal'] = {
  async get(teamId, restoreId) {
    const found = await rows().findOne({ _id: key(teamId, 'restore', restoreId) })

    return found?.kind === 'restore' ? found.record : null
  },
  async save(record) {
    const { teamId, restoreId, step } = record
    const _id = key(teamId, 'restore', restoreId)

    if (step === 'fenced') {
      try {
        await rows().insertOne({ _id, kind: 'restore', record }, durable)

        return
      } catch (error) {
        if (!duplicate(error)) throw error
      }
    } else {
      const changed = await rows().updateOne(
        {
          _id,
          kind: 'restore',
          'record.artifactId': record.artifactId,
          'record.from.machineId': record.from.machineId,
          'record.from.generation': record.from.generation,
          'record.target.machineId': record.target.machineId,
          'record.target.generation': record.target.generation,
          'record.step': steps[steps.indexOf(step) - 1],
        },
        { $set: { 'record.step': step } },
        durable,
      )

      if (changed.matchedCount) return
    }
    const current = await journal.get(teamId, restoreId)

    if (
      current?.artifactId !== record.artifactId ||
      !sameBinding(current.from, record.from) ||
      !sameBinding(current.target, record.target) ||
      steps.indexOf(current.step) < steps.indexOf(step)
    )
      throw new RecoveryError('restore_conflict')
  },
}

const catalog: RecoveryPorts['catalog'] = {
  async add(entry) {
    await rows().insertOne(
      { _id: key(entry.teamId, 'copy', entry.artifactId), kind: 'copy', entry },
      durable,
    )
  },
  async find(teamId, artifactId) {
    const found = await rows().findOne({ _id: key(teamId, 'copy', artifactId) })

    return found?.kind === 'copy' ? found.entry : null
  },
}

/** A lock shared by copies and restores. It never expires while the owner could still write. */
export function recoveryState(
  runnerId: string,
): Pick<RecoveryPorts, 'catalog' | 'journal' | 'withTeamLock'> {
  requireIds(runnerId)

  return {
    catalog,
    journal,
    async withTeamLock(teamId, run) {
      const _id = key(teamId, 'lock')
      const attemptId = randomUUID()
      const hold = { teamId, runnerId, attemptId, startedAt: new Date() }

      try {
        await rows().insertOne({ _id, kind: 'lock', hold }, durable)
      } catch (error) {
        if (!duplicate(error)) throw error
        throw new RecoveryError('recovery_busy')
      }
      try {
        return await run()
      } finally {
        await rows().deleteOne({ _id, 'hold.attemptId': attemptId }, durable)
      }
    },
  }
}

/** Internal recovery after a crash; a timer or a disconnect does not prove the writer is gone. */
export async function releaseStoppedRecovery(
  teamId: string,
  stopped: (hold: Readonly<Hold>) => Promise<boolean>,
): Promise<boolean> {
  const _id = key(teamId, 'lock')
  const found = await rows().findOne({ _id })

  if (found?.kind !== 'lock' || !(await stopped(found.hold))) return false

  return (
    (await rows().deleteOne({ _id, 'hold.attemptId': found.hold.attemptId }, durable))
      .deletedCount === 1
  )
}
