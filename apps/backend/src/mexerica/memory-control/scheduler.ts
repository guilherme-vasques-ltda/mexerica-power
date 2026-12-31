// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { resolveRecordsProvider } from '@/lib/agent/memory-slots/records-wire'
import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import { sweepPlaybookMethods } from '../memory-methods/cleanup'
import { indexMethodProposals } from '../memory-methods/proposals'
import { flushRevokedSkills } from '../memory-methods/revoke'
import { sweepOrphanNotebooks } from '../notebooks/cleanup'

import { dreamingDue } from './dreaming'
import { settings } from './settings'

import type { MemoryControls } from '@/lib/agent/memory-slots/types-records'

let timer: ReturnType<typeof setInterval> | undefined
let running = false

export type ReviewDueDeps = {
  controls: () => Pick<MemoryControls, 'scan'> | undefined
  now: () => Date
  settings: typeof settings
}

/** Claim at most four opted-in accounts each minute, one page per account
 * per hour. A crashed worker's claim expires without a manual unlock. */
export async function reviewDue(overrides?: Partial<ReviewDueDeps>) {
  const deps: ReviewDueDeps = {
    controls: () => resolveRecordsProvider()?.provider.records?.controls,
    now: () => new Date(),
    settings,
    ...overrides,
  }
  const controls = deps.controls()

  if (!controls || running) return
  running = true
  try {
    await dreamingDue(deps).catch((err: unknown) => {
      logError('memory.dreaming_failed', err)
    })
    for (let n = 0; n < 4; n++) {
      const now = deps.now()
      const account = await deps
        .settings()
        .findOneAndUpdate(
          { reviewEnabled: true, paused: false, nextReview: { $lte: now } },
          { $set: { nextReview: new Date(now.getTime() + 3600000) }, $inc: { reviewSeq: 1 } },
          { sort: { nextReview: 1 }, returnDocument: 'after' },
        )

      if (!account) break
      await controls.scan(
        { userId: account.userId, teamId: account.teamId },
        { revision: account.revision, reviewSeq: account.reviewSeq },
      )
    }
  } finally {
    running = false
  }
}

let cleaning = false

async function cleanup() {
  if (cleaning) return
  cleaning = true
  try {
    await Promise.all([
      sweepOrphanNotebooks().catch((err: unknown) => {
        logError('memory.notebook_cleanup_failed', err)
      }),
      sweepPlaybookMethods().catch((err: unknown) => {
        logError('memory.method_cleanup_failed', err)
      }),
    ])
    await flushRevokedSkills()
  } finally {
    cleaning = false
  }
}

export function startMemoryReview() {
  if (timer) return
  void Promise.all([
    settings().createIndex({ userId: 1, teamId: 1 }, { unique: true }),
    settings().createIndex(
      { dreamingEnabled: 1, paused: 1, nextDream: 1 },
      { partialFilterExpression: { dreamingEnabled: true } },
      {},
    ),
    settings().createIndex({ reviewEnabled: 1, paused: 1, nextReview: 1 }),
    db().collection('mexerica_memory_skill_cleanup').createIndex({ dueAt: 1 }),
    indexMethodProposals(),
    db()
      .collection('mexerica_memory_reviews')
      .createIndex({ userId: 1, teamId: 1, state: 1, createdAt: -1, _id: -1 }),
  ]).catch((err: unknown) => {
    logError('memory.review_index_failed', err)
  })
  timer = setInterval(() => {
    void cleanup().catch((err: unknown) => {
      logError('memory.skill_cleanup_failed', err)
    })
    void reviewDue().catch((err: unknown) => {
      logError('memory.review_failed', err)
    })
  }, 60_000)
  timer.unref()
}
export function stopMemoryReview() {
  if (timer) clearInterval(timer)
  timer = undefined
}
