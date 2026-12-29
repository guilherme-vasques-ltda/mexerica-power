// What each specialist did for a person, and whether the person turned it off. Rows belong to one
// person in one team and are never shown to anyone else.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import type { DiskCleanup, DiskReport } from './report'

export type SpecialistId = 'maintenance'
export type SpecialistScope = { userId: string; teamId: string }

export type SpecialistRun = SpecialistScope & {
  _id: ObjectId
  specialist: SpecialistId
  askedBy: 'person' | 'berga'
  device: { id: string; label: string }
  report: DiskReport
  at: Date
}

export type SpecialistCleanup = SpecialistScope & {
  _id: ObjectId
  specialist: SpecialistId
  device: { id: string; label: string }
  cleanup: DiskCleanup
  at: Date
}

type SpecialistSetting = { userId: string; specialist: SpecialistId; off: boolean }

const KEPT_SECONDS = 90 * 24 * 60 * 60
const SHOWN = 20

const runs = () => db().collection<SpecialistRun>('mexerica_specialist_runs')
const cleanups = () => db().collection<SpecialistCleanup>('mexerica_specialist_runs')
const settings = () => db().collection<SpecialistSetting>('mexerica_specialist_settings')

let indexed: Promise<unknown> | null = null

function ensureIndexes(): Promise<unknown> {
  indexed ??= Promise.all([
    runs().createIndex({ at: 1 }, { expireAfterSeconds: KEPT_SECONDS }),
    runs().createIndex({ userId: 1, teamId: 1, specialist: 1, at: -1 }),
    settings().createIndex({ userId: 1, specialist: 1 }, { unique: true }),
  ]).catch((error: unknown) => {
    indexed = null
    throw error
  })

  return indexed
}

export const specialistStore = {
  isOn: async (userId: string, specialist: SpecialistId) =>
    (await settings().findOne({ userId, specialist }))?.off !== true,
  setOn: async (userId: string, specialist: SpecialistId, on: boolean) => {
    await ensureIndexes()
    await settings().updateOne({ userId, specialist }, { $set: { off: !on } }, { upsert: true })
  },
  /** The window and Berga may follow the same analysis to its end; it is kept once. */
  add: async ({ _id, ...run }: SpecialistRun): Promise<void> => {
    await ensureIndexes()
    await runs().updateOne(
      { userId: run.userId, 'device.id': run.device.id, 'report.scan': run.report.scan },
      { $setOnInsert: { _id, ...run } },
      { upsert: true },
    )
  },
  list: ({ userId, teamId }: SpecialistScope, specialist: SpecialistId) =>
    runs()
      .find({ userId, teamId, specialist, report: { $exists: true } })
      .sort({ at: -1 })
      .limit(SHOWN)
      .toArray(),
  addCleanup: async (cleanup: SpecialistCleanup): Promise<void> => {
    await ensureIndexes()
    await cleanups().insertOne(cleanup)
  },
  listCleanups: ({ userId, teamId }: SpecialistScope, specialist: SpecialistId) =>
    cleanups()
      .find({ userId, teamId, specialist, cleanup: { $exists: true } })
      .sort({ at: -1 })
      .limit(SHOWN)
      .toArray(),
}

export type SpecialistStore = typeof specialistStore
