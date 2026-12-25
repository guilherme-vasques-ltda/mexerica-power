// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { unsure } from './bar-job.ts'

import type { BarGoal, BarUpdate } from '../../../../../packages/skyberga/src/bar.ts'

/**
 * The bar's update with how the last requests ended. The next action takes a finished list away, but
 * what was not confirmed comes back with the next list until the person closes it or the session
 * ends.
 */
export function useEndedJobs(update: BarUpdate | undefined, sessionId: string | null) {
  const job = update?.job ?? null
  const ended = job?.over ? job : null
  const name = ended ? JSON.stringify(ended) : ''
  const fresh = { sessionId, name, ended, closed: false, kept: [] as BarGoal[] }
  const [was, setWas] = useState(fresh)
  let now = was

  if (was.sessionId !== sessionId) now = fresh
  else if (was.name !== name)
    now = {
      ...fresh,
      kept: was.closed ? [] : [...was.kept, ...(was.ended?.goals.filter(unsure) ?? [])],
    }
  if (now !== was) setWas(now)
  const own = now.closed ? null : job
  const shown =
    now.kept.length && (!own || own.over)
      ? { over: true, yours: own?.yours ?? false, goals: [...now.kept, ...(own?.goals ?? [])] }
      : own

  return {
    update: update && { ...update, job: shown },
    close: () => setWas({ ...now, closed: true, kept: [] }),
  }
}
