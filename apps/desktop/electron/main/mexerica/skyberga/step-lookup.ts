// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { id } from '../../../../../../packages/skyberga/src/schema.ts'
import { pauseFor } from './step-evidence.ts'
import { heldReport, isOver } from './step-held.ts'

import type { WorkReport } from './step-left.ts'
import type { RecordOfWork } from './step-result.ts'

type Work = Pick<RecordOfWork, 'id' | 'turnId' | 'grant'> & {
  finished: Promise<void>
  abort: AbortController
  lookupClosed: boolean
  steps: readonly unknown[]
  tried?: number
}

type Cut = Pick<Work, 'turnId' | 'lookupClosed'> & {
  asked: number
  abort: AbortController
  report: Pick<WorkReport, 'status'>
}

/** Cuts the work a stop reaches: its turn, or what was asked before. True when it was running. */
export function cutWork(job: Cut | null, { at, turnId }: { at?: number; turnId?: string }) {
  if (!job || !(turnId ? turnId === job.turnId : at === undefined || job.asked <= at)) return false
  if (turnId !== undefined || at === undefined) job.lookupClosed = true
  job.abort.abort()

  return job.report.status === 'running'
}

async function settle(work: Work, ms: number) {
  const timer = new AbortController()

  try {
    await Promise.race([work.finished, pauseFor(ms, timer.signal)])
  } finally {
    timer.abort()
  }
}

export function workLookup<T extends Work>(
  getWork: () => T | null,
  report: (work: T) => WorkReport,
) {
  function find(workId: string, sessionId?: string) {
    const current = getWork()

    return current?.id === workId && (!sessionId || current.grant.sessionId === sessionId)
      ? current
      : null
  }

  return {
    /** Whether its last step went out, or is going out now. */
    triedLast(workId: string) {
      const work = find(workId)

      return !!work && work.tried === work.steps.length - 1
    },
    /** Ends this work alone. What is asked for before or after it is not touched. */
    leave(workId: string) {
      find(workId)?.abort.abort()
    },
    async wait(workId: string, ms: number, sessionId?: string) {
      const current = find(workId, sessionId)

      if (!current) return null
      await settle(current, ms)

      return report(current)
    },
    async lookup(
      body: Record<string, unknown>,
      sessionId: string,
      until: number,
      recheck: (ms: number) => Promise<boolean | 'paused'>,
    ) {
      const { work, turnId } = body
      const scoped = Object.hasOwn(body, 'turnId')

      if (!id(work) || (scoped && !id(turnId))) return null
      const current = find(work, sessionId)

      if (!current || current.lookupClosed || (scoped && current.turnId !== turnId)) return null
      await settle(current, until - performance.now())

      // Work that is done, cancelled or dropped by a correction has nothing to wait for Continue for.
      const seen = await recheck(isOver(report(current)) ? 0 : until - performance.now())

      if (!seen || current !== getWork() || current.lookupClosed) return null

      return seen === 'paused' ? heldReport(report(current)) : report(current)
    },
  }
}
