// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { nextNight, previousDay } from '@/mexerica/memory-control/dreaming'

import { personal, reconcileRow } from './reviews-scan'

import type { ReviewDeps } from './reviews-scan'
import type { Owner } from '@/mexerica/memory-control/settings'
import type { ObjectId } from 'mongodb'

const LIMIT = 64

/** An independent rotating sample of live personal records. Prior quotes
 * establish provenance, only yesterday's speech can suggest a change.
 * Expired and long-unused records can also prompt a human review. */
export async function dream(owner: Owner, deps: ReviewDeps, nextDream: Date, revision?: number) {
  const fence = { ...owner, dreamingEnabled: true, paused: false, nextDream, revision }
  const account = await deps.settings().findOne(fence)

  if (!account || !(await deps.getTeamMembership(owner.userId, owner.teamId))) return
  const prefs = await deps.preferences(owner)

  if (prefs.paused || prefs.revision !== revision || !prefs.dreamingEnabled) return
  const now = deps.now()
  const zone = prefs.dreamingTimeZone ?? 'UTC'
  const night = previousDay(now, zone)
  const due = nextNight(now, zone)

  if (account.lastDreamingReview && account.lastDreamingReview.day >= night.day) {
    await deps.settings().updateOne(fence, { $set: { nextDream: due } })

    return
  }
  const page = (cursor?: ObjectId) =>
    deps
      .agentMemories()
      .find(
        {
          ...personal(owner),
          ...(cursor ? { _id: { $lt: cursor } } : {}),
          feedback: { $ne: 'wrong' },
          conversationId: {
            $type: 'string',
            $nin: [...prefs.ignoredSources, ...prefs.temporaryTasks],
          },
        },
        { maxTimeMS: 500, projection: { history: 0, hybridVector: 0 } },
      )
      .sort({ _id: -1 })
      .limit(LIMIT + 1)
      .toArray()
  let rows = await page(account.dreamCursor)

  if (account.dreamCursor && !rows.length) rows = await page()
  const hasNext = rows.length > LIMIT

  if (hasNext) rows.pop()
  const sources = rows.flatMap((r) => (r.conversationId ? [r.conversationId] : []))
  const quotes = await deps.collectQuotes(owner, prefs, sources, night)

  await deps.inMemoryPool({ ...owner, scope: 'personal' }, async (session) => {
    const current = await deps.preferences(owner, session)

    if (
      current.paused ||
      current.revision !== revision ||
      !(await deps.getTeamMembership(owner.userId, owner.teamId))
    )
      return
    const result = await deps.settings().updateOne(
      { ...fence, reviewSeq: account.reviewSeq ?? { $exists: false } },
      {
        $set: {
          nextDream: due,
          ...(hasNext ? { dreamCursor: rows.at(-1)?._id } : {}),
        },
        ...(!hasNext ? { $unset: { dreamCursor: '' } } : {}),
      },
      { session },
    )

    if (!result.matchedCount) return
    const ctx = { deps, now, owner, quotes, rows, session, since: night.start }
    let suggestions = 0

    for (const row of rows) suggestions += (await reconcileRow(ctx, row)) ?? 0
    const lastDreamingReview = {
      day: night.day,
      reviewedAt: now,
      reviewed: rows.length,
      statements: quotes.filter((q) => q.at >= night.start).length,
      suggestions,
    }

    await deps
      .settings()
      .updateOne({ _id: account._id }, { $set: { lastDreamingReview } }, { session })
  })
}
