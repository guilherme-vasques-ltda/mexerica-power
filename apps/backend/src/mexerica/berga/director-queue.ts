// Scheduling is independent of the five lines that fit on the summary card.
import { MINUTE } from './brief-policy'
import { MAX_SUMMARY_LINES } from './director-memory'

import type { DirectorItem } from './director-gate'
import type { DeferredCheck, DirectorDoc, DirectorLine } from './director-store'

export function directorQueue(doc: DirectorDoc, items: DirectorItem[], now: Date, sweep: boolean) {
  const waiting = new Map((doc.deferred ?? []).map((entry) => [entry.sessionId, entry]))
  const retries = new Map<string, DeferredCheck>()
  const work = items.filter((item) => item.ownPrivate)
  const eligible = work.filter((item) => {
    const last = waiting.get(item.sessionId)

    if (!last || last.at.getTime() !== item.attentionAt.getTime()) return true
    retries.set(item.sessionId, last)

    return sweep || last.retryAt <= now
  })
  const due = (item: DirectorItem) => retries.get(item.sessionId)?.retryAt.getTime() ?? 0
  const pick = eligible.toSorted((a, b) => due(a) - due(b))[0]

  function afterCheck(retry: boolean) {
    if (pick) {
      const attempts = (retries.get(pick.sessionId)?.attempts ?? 0) + 1

      retries.delete(pick.sessionId)
      if (retry) {
        const delay = Math.max(
          doc.settings.intervalMinutes,
          Math.min(360, 10 * 2 ** Math.min(attempts, 6)),
        )

        retries.set(pick.sessionId, {
          sessionId: pick.sessionId,
          at: pick.attentionAt,
          attempts,
          retryAt: new Date(now.getTime() + delay * MINUTE),
        })
      }
    }

    return [...retries.values()]
  }

  // A slot for the actual decision, then any outstanding questions, then queued work.
  const others = items.filter((item) => !item.ownPrivate)
  const shown = [
    ...others.slice(0, MAX_SUMMARY_LINES - (pick ? 1 : 0)),
    ...(pick ? [pick] : []),
    ...work.filter((item) => item !== pick),
  ].slice(0, MAX_SUMMARY_LINES)

  return { pick, shown, afterCheck }
}

export const queuedLine = ({ sessionId, title }: DirectorItem): DirectorLine => ({
  sessionId,
  title,
  verdict: 'skipped',
  reason: 'queued',
})
