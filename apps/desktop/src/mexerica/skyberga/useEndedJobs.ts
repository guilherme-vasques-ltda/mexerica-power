// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { goalsOf, unsure } from './bar-job.ts'

import type { BarJob, BarUpdate } from '../../../../../packages/skyberga/src/bar.ts'

/**
 * What was not confirmed stays until the person closes it or the session ends.
 */
export function useEndedJobs(
  update: BarUpdate | undefined,
  sessionId: string | null,
  hides?: (receiptId?: string) => boolean,
) {
  const job = update?.job ?? null
  const ended = job?.over ? job : null
  const name = ended?.receiptId ?? (ended ? JSON.stringify(ended) : '')
  const fresh = { sessionId, name, ended, closed: false, kept: [] as BarJob[] }
  const [was, setWas] = useState(fresh)
  let now = was

  if (was.sessionId !== sessionId) now = fresh
  else if (was.name !== name) {
    const goals = was.ended && goalsOf(was.ended).filter(unsure)

    now = {
      ...fresh,
      kept:
        !was.closed && was.ended && goals?.length
          ? [...was.kept, { ...was.ended, goals, half: undefined }]
          : was.kept,
    }
  }
  if (now !== was) setWas(now)
  const covered = (item: BarJob) => hides?.(item.receiptId) === true
  const own = now.closed ? null : ended && covered(ended) ? { ...ended, goals: [] } : job

  return {
    update: update && { ...update, job: own },
    kept: now.kept.flatMap((item) => (covered(item) ? [] : item.goals)),
    close: () => setWas({ ...now, closed: ended !== null, kept: [] }),
  }
}
