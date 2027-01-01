import { db } from '@/lib/db'

import { WIKI_LIMITS } from './schema'

import type { WikiDoc, WikiVersionDoc, WikiWait } from './schema'

export const WIKI_LEASE_MS = 10 * 60_000

export const projectWikis = () => db().collection<WikiDoc>('mexerica_project_wikis')
export const projectWikiVersions = () =>
  db().collection<WikiVersionDoc>('mexerica_project_wiki_versions')

let indexes: Promise<unknown> | undefined

export function prepareWikiStore() {
  indexes ??= Promise.all([
    projectWikiVersions().createIndex(
      { teamId: 1, projectId: 1, revision: -1 },
      { name: 'mexerica_project_wiki_versions_page', unique: true },
    ),
    projectWikis().createIndex(
      { teamId: 1, 'pending.last': 1 },
      {
        name: 'mexerica_project_wikis_pending',
        partialFilterExpression: { pending: { $exists: true } },
      },
    ),
    projectWikis().createIndex({ 'auto.userId': 1 }, { name: 'mexerica_project_wikis_auto' }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export const getWiki = (teamId: string, projectId: string) =>
  projectWikis().findOne({ _id: projectId, teamId })

export async function ensureWiki(teamId: string, projectId: string, now: Date) {
  await prepareWikiStore()
  await projectWikis().updateOne(
    { _id: projectId, teamId },
    {
      $setOnInsert: {
        pages: [],
        blocks: [],
        revision: 0,
        auto: { on: false, userId: '', perDay: WIKI_LIMITS.defaultPerDay },
        heads: {},
        state: 'idle',
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true },
  )

  return getWiki(teamId, projectId)
}

/** Newest first, every version that is kept. */
export const wikiVersions = (teamId: string, projectId: string) =>
  projectWikiVersions().find({ teamId, projectId }).sort({ revision: -1 }).toArray()

export type WikiVersionHead = Pick<WikiVersionDoc, 'revision' | 'reasons' | 'changes' | 'at'>

/** The last versions without their pages and blocks, for the page that is read all the time. */
export const wikiVersionHeads = (teamId: string, projectId: string): Promise<WikiVersionHead[]> =>
  projectWikiVersions()
    .find({ teamId, projectId })
    .project<WikiVersionHead>({ revision: 1, reasons: 1, changes: 1, at: 1 })
    .sort({ revision: -1 })
    .limit(WIKI_LIMITS.recentChanges)
    .toArray()

const dayOf = (now: Date) => now.toISOString().slice(0, 10)

export const usedToday = (wiki: Pick<WikiDoc, 'runs'> | null, now: Date) =>
  wiki?.runs?.day === dayOf(now) ? wiki.runs.count : 0

export const tokensToday = (wiki: Pick<WikiDoc, 'runs'> | null, now: Date) =>
  wiki?.runs?.day === dayOf(now) ? (wiki.runs.tokens ?? 0) : 0

/** Keeps a run's lease alive; false when the run no longer holds it. */
export async function renewWikiLease(
  teamId: string,
  projectId: string,
  leaseId: string,
  now: Date,
): Promise<boolean> {
  const { matchedCount } = await projectWikis().updateOne(
    { _id: projectId, teamId, 'lease.id': leaseId },
    { $set: { 'lease.until': new Date(now.getTime() + WIKI_LEASE_MS) } },
  )

  return matchedCount > 0
}

/** Adds to what today already has; another day starts from zero. */
async function addToday(
  teamId: string,
  projectId: string,
  now: Date,
  added: { count: number; tokens: number },
) {
  const day = dayOf(now)
  const plus = (field: 'count' | 'tokens') => ({
    $add: [
      { $cond: [{ $eq: ['$runs.day', day] }, { $ifNull: [`$runs.${field}`, 0] }, 0] },
      added[field],
    ],
  })
  const doc = await projectWikis().findOneAndUpdate(
    { _id: projectId, teamId },
    [{ $set: { runs: { day, count: plus('count'), tokens: plus('tokens') } } }],
    { returnDocument: 'after', projection: { runs: 1 } },
  )

  return doc?.runs
}

/** Counts an update the moment it first asks the AI, whatever comes out of it. */
export const countWikiRun = (teamId: string, projectId: string, now: Date) =>
  addToday(teamId, projectId, now, { count: 1, tokens: 0 })

/** Adds what one request of an update spent. */
export const spendWikiTokens = (teamId: string, projectId: string, now: Date, tokens: number) =>
  addToday(teamId, projectId, now, { count: 0, tokens })

/**
 * Ends a run and frees its lease. With `wait` the work stays for later; without it only what
 * arrived during the run stays. A first writing that failed too often keeps none: trying again would
 * spend the plan of whoever turned it on for nothing.
 */
export async function finishWikiRun(input: {
  teamId: string
  projectId: string
  leaseId: string
  startedAt: Date
  now: Date
  error?: string
  failures?: number
  wait?: { until: Date; why: WikiWait }
}) {
  const { wait } = input
  const pending = wait
    ? { $mergeObjects: ['$pending', { until: wait.until, why: wait.why }] }
    : { $cond: [{ $gt: ['$pending.last', input.startedAt] }, '$pending', '$$REMOVE'] }
  const stops = Boolean(input.error) && (input.failures ?? 0) >= WIKI_LIMITS.firstTries

  await projectWikis().updateOne(
    { _id: input.projectId, teamId: input.teamId, 'lease.id': input.leaseId },
    [
      {
        $set: {
          state: input.error ? 'failed' : 'idle',
          error: input.error ? { $literal: input.error } : '$$REMOVE',
          failures: input.failures ?? '$$REMOVE',
          lease: '$$REMOVE',
          updatedAt: input.now,
          pending: stops ? { $cond: [{ $eq: ['$revision', 0] }, '$$REMOVE', pending] } : pending,
        },
      },
    ],
  )
}

export async function removeProjectWiki(teamId: string, projectId: string) {
  await Promise.all([
    projectWikis().deleteOne({ _id: projectId, teamId }),
    projectWikiVersions().deleteMany({ teamId, projectId }),
  ])
}
