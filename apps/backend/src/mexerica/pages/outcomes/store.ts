import { createHash, randomUUID } from 'node:crypto'

import { z } from 'zod'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { prototypes } from '../../prototypes/store'
import { allPages } from '../gateway'

import { available, comparable, judge, snapshot, windows } from './policy'

import type { MexericaPagesSettings } from '@/config/mexerica-pages'
import type { PublishedPage } from '../gateway'
import type { Day, Result, Snapshot } from './policy'

const id = z.uuid()
const count = z.number().int().nonnegative().max(1_000_000_000).nullable()
const counts = z.object({ before: count, after: count }).strict()

export const startOutcomeInput = z
  .object({
    pageId: id,
    version: z.number().int().positive(),
    updated: z.number().int().positive(),
    goal: z.string().trim().min(1).max(240),
    measure: z.string().trim().min(1).max(240),
    direction: z.enum(['higher', 'lower']),
    controls: z.array(id).min(2).max(6),
  })
  .strict()
const outcomeMeasurements = z
  .object({
    day: z.union([z.literal(14), z.literal(28)]),
    fullWindows: z.boolean(),
    target: counts,
    controls: z.array(counts.extend({ id })).max(6),
  })
  .strict()

export const recordOutcomeInput = outcomeMeasurements.extend({
  decision: z.string().trim().min(1).max(500),
  previewId: z.uuid(),
})
export const previewOutcomeInput = outcomeMeasurements.extend({ preview: z.literal(true) })

type Start = z.infer<typeof startOutcomeInput>
type Measurements = z.infer<typeof outcomeMeasurements>
type RecordOutcome = z.infer<typeof recordOutcomeInput>
type Review = Omit<RecordOutcome, 'day' | 'previewId'> & { result: Result; recordedAt: string }
type Preview = { id: string; digest: string }
type OutcomeDoc = {
  _id: string
  userId: string
  teamId: string
  target: Snapshot
  goal: string
  measure: string
  direction: Start['direction']
  controls: Snapshot[]
  reviews?: Partial<Record<Day, Review>>
  previews?: Partial<Record<Day, Preview>>
}

export const PAGE_OUTCOMES_COLLECTION = 'mexerica_page_outcomes'
export const outcomes = () => db().collection<OutcomeDoc>(PAGE_OUTCOMES_COLLECTION)
const conflict = () =>
  new AppError(409, 'pages_conflict', 'The page changed. Reload and try again.')
const previewChanged = () =>
  new AppError(409, 'pages_outcome_preview_changed', 'The result changed. Review it again.')
const duplicate = (error: unknown) =>
  Boolean(error && typeof error === 'object' && 'code' in error && error.code === 11000)
const view = ({
  _id,
  userId: _owner,
  teamId: _team,
  previews: _previews,
  ...record
}: OutcomeDoc) => ({
  id: _id,
  ...record,
})
const pageMap = (pages: PublishedPage[]) => new Map(pages.map((page) => [page.id, page]))

let indexed: Promise<string> | undefined

function ensureIndex() {
  indexed ??= outcomes()
    .createIndex({ userId: 1, 'target.updated': -1, _id: 1 })
    .catch((error: unknown) => {
      indexed = undefined
      throw error
    })

  return indexed
}

export async function listOutcomes(owner: string) {
  await ensureIndex()

  return (
    await outcomes().find({ userId: owner }).sort({ 'target.updated': -1, _id: 1 }).toArray()
  ).map(view)
}

export async function startOutcome(
  settings: NonNullable<MexericaPagesSettings>,
  owner: string,
  input: Start,
  now = Date.now() / 1000,
) {
  const pages = pageMap((await allPages(settings, owner)).pages)
  const target = pages.get(input.pageId)

  if (
    !available(target, now) ||
    target.version !== input.version ||
    target.updated !== input.updated
  )
    throw conflict()
  const controls = [...new Set(input.controls)].map((key) => pages.get(key))

  if (controls.length !== input.controls.length) throw conflict()
  const candidates = controls.filter(
    (page): page is PublishedPage => !!page && comparable(page, target, now),
  )

  if (candidates.length !== input.controls.length) throw conflict()
  const sources = [target, ...candidates].map((page) => page.source)
  const owned = await prototypes()
    .find(
      {
        _id: { $in: sources },
        userId: owner,
        deletingPage: { $exists: false },
        erasingAccountSpaces: { $exists: false },
      },
      { projection: { teamId: 1 } },
    )
    .toArray()
  const teamId = owned.find(({ _id }) => _id === target.source)?.teamId

  if (!teamId || owned.length !== sources.length || owned.some((line) => line.teamId !== teamId))
    throw conflict()

  const key = createHash('sha256')
    .update(JSON.stringify([owner, target.id, target.version, target.updated]))
    .digest('hex')
  const record = {
    _id: key,
    teamId,
    userId: owner,
    target: snapshot(target),
    controls: candidates.map(snapshot),
    goal: input.goal,
    measure: input.measure,
    direction: input.direction,
  }

  try {
    await outcomes().insertOne(record)
  } catch (error) {
    if (!duplicate(error)) throw error
    const previous = await outcomes().findOne({ _id: key, userId: owner })

    if (
      previous &&
      previous.goal === input.goal &&
      previous.measure === input.measure &&
      previous.direction === input.direction &&
      previous.controls
        .map((item) => item.id)
        .sort((a, b) => a.localeCompare(b))
        .join() === [...input.controls].sort((a, b) => a.localeCompare(b)).join()
    )
      return view(previous)
    throw conflict()
  }

  return view(record)
}

export async function saveOutcome(
  settings: NonNullable<MexericaPagesSettings>,
  owner: string,
  id: string,
  input: RecordOutcome,
  now = Date.now() / 1000,
) {
  const { day, previewId, ...values } = input
  const { record, result } = await evaluateOutcome(settings, owner, id, input, now)
  const preview = record.previews?.[day]

  if (!preview || preview.id !== previewId || preview.digest !== previewDigest(input, result))
    throw previewChanged()
  const field = `reviews.${day}` as const
  const previewField = `previews.${day}` as const
  const review = { ...values, result, recordedAt: new Date(now * 1000).toISOString() }
  const updated = await outcomes().findOneAndUpdate(
    { _id: id, userId: owner, [field]: { $exists: false }, [`${previewField}.id`]: previewId },
    { $set: { [field]: review }, $unset: { [previewField]: '' } },
    { returnDocument: 'after' },
  )

  if (!updated) throw previewChanged()

  return view(updated)
}

export async function checkOutcome(
  settings: NonNullable<MexericaPagesSettings>,
  owner: string,
  id: string,
  input: Measurements,
  now = Date.now() / 1000,
) {
  const { result } = await evaluateOutcome(settings, owner, id, input, now)
  const day = input.day
  const digest = previewDigest(input, result)
  const pending = { _id: id, userId: owner, [`reviews.${day}`]: { $exists: false } }
  const field = `previews.${day}` as const
  const updated = await outcomes().findOneAndUpdate(
    { ...pending, [`${field}.digest`]: { $ne: digest } },
    { $set: { [field]: { id: randomUUID(), digest } } },
    { returnDocument: 'after' },
  )
  // The same review in another window keeps its identifier.
  const current = updated ?? (await outcomes().findOne({ ...pending, [`${field}.digest`]: digest }))
  const preview = current?.previews?.[day]

  if (!preview) throw conflict()

  return { ...result, previewId: preview.id }
}

function previewDigest({ day, fullWindows, target, controls }: Measurements, result: Result) {
  const measurements = controls
    .map(({ id, before, after }) => [id, before, after] as const)
    .sort(([a], [b]) => a.localeCompare(b))

  return createHash('sha256')
    .update(JSON.stringify([day, fullWindows, target.before, target.after, measurements, result]))
    .digest('hex')
}

async function evaluateOutcome(
  settings: NonNullable<MexericaPagesSettings>,
  owner: string,
  id: string,
  input: Measurements,
  now = Date.now() / 1000,
) {
  const record = await outcomes().findOne({ _id: id, userId: owner })

  if (!record) throw new AppError(404, 'not_found', 'Page check not found')
  const { day, ...values } = input
  const ids = input.controls.map((row) => row.id)

  if (
    record.reviews?.[day] ||
    now < windows(record.target.updated, day).end ||
    new Set(ids).size !== ids.length ||
    ids.some((key) => !record.controls.some((item) => item.id === key))
  )
    throw conflict()
  const pages = pageMap((await allPages(settings, owner)).pages)

  const result = judge(
    record.target,
    record.controls,
    pages,
    day,
    values.fullWindows,
    record.direction,
    values.target,
    values.controls,
    now,
  )

  return { record, result }
}
