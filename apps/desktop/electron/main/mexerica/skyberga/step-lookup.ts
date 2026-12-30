// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { id } from '../../../../../../packages/skyberga/src/schema.ts'
import { pauseFor } from './step-evidence.ts'

import type { WorkReport } from './step-left.ts'
import type { RecordOfWork } from './step-result.ts'

type Work = Pick<RecordOfWork, 'id' | 'turnId' | 'grant' | 'abort'> & { finished: Promise<void> }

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
      recheck: (ms: number) => Promise<boolean>,
    ) {
      const { work, turnId } = body
      const scoped = Object.hasOwn(body, 'turnId')

      if (!id(work) || (scoped && !id(turnId))) return null
      const current = find(work, sessionId)

      if (!current || current.abort.signal.aborted || (scoped && current.turnId !== turnId))
        return null
      await settle(current, until - performance.now())

      return (await recheck(until - performance.now())) &&
        current === getWork() &&
        !current.abort.signal.aborted
        ? report(current)
        : null
    },
  }
}
