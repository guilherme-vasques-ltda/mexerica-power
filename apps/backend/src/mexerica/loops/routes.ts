// Loops (MEP-994), mounted at /teams/:teamId/mexerica-home/loops: each person sees the loops of
// their own Bots, what they cost this week, and pauses, resumes or removes them.
import { Hono } from 'hono'

import { isForgotten, visibleChecks, WEEK_MS } from './policy'
import { listLoops, pauseLoop, removeLoop, resumeLoop } from './service'

import type { Loop } from './store'

/** Tokens of the checks that ran in the week before `now`. */
export function weekTokens(loop: Pick<Loop, 'wakes'>, now: Date): number {
  const since = now.getTime() - WEEK_MS

  return loop.wakes
    .filter((wake) => wake.at.getTime() >= since)
    .reduce((sum, wake) => sum + (wake.tokens ?? 0), 0)
}

export function presentLoop(loop: Loop, now: Date) {
  return {
    id: loop._id.toHexString(),
    sessionId: loop.sessionId,
    reason: loop.reason,
    check: loop.check,
    status: loop.status,
    checks: visibleChecks(loop),
    maxChecks: loop.maxChecks,
    nextCheckAt: loop.status === 'active' ? (loop.nextCheckAt?.toISOString() ?? null) : null,
    deadlineAt: loop.deadlineAt.toISOString(),
    createdAt: loop.createdAt.toISOString(),
    endedAt: loop.endedAt?.toISOString() ?? null,
    outcome: loop.outcome ?? null,
    verdict: loop.verdict ?? null,
    tokensWeek: weekTokens(loop, now),
    tokensTotal: loop.tokens,
    forgotten: isForgotten(loop),
  }
}

/** What the team route sets before these: the signed-in person and the team. */
export type OwnerVariables = { userId: string; teamId: string }

export type LoopRouteDeps = {
  now: () => Date
  list: typeof listLoops
  pause: typeof pauseLoop
  resume: typeof resumeLoop
  remove: typeof removeLoop
}

const liveDeps: LoopRouteDeps = {
  now: () => new Date(),
  list: listLoops,
  pause: pauseLoop,
  resume: resumeLoop,
  remove: removeLoop,
}

export function createLoopRoutes(deps: Partial<LoopRouteDeps> = {}) {
  const { now, list, pause, resume, remove } = { ...liveDeps, ...deps }
  const app = new Hono<{ Variables: OwnerVariables }>()
  const owner = (c: { get: (key: 'userId' | 'teamId') => string }) => ({
    userId: c.get('userId'),
    teamId: c.get('teamId'),
  })

  app.get('/', async (c) => {
    const at = now()
    const rows = (await list(owner(c), at)).map((loop) => presentLoop(loop, at))

    return c.json({
      loops: rows,
      tokensWeek: rows.reduce((sum, row) => sum + row.tokensWeek, 0),
    })
  })

  app.post('/:loopId/pause', async (c) =>
    c.json(presentLoop(await pause(owner(c), c.req.param('loopId'), now()), now())),
  )

  app.post('/:loopId/resume', async (c) =>
    c.json(presentLoop(await resume(owner(c), c.req.param('loopId'), now()), now())),
  )

  app.delete('/:loopId', async (c) =>
    c.json(presentLoop(await remove(owner(c), c.req.param('loopId'), now()), now())),
  )

  return app
}
