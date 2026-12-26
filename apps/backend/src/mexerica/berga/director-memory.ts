// The Director's memory between wakes and the one summary card each wake leaves. Pure.
import { createHash } from 'node:crypto'

import { DAY } from './brief-policy'

import type { DirectorItem } from './director-gate'
import type { DirectorLine, DirectorSummary, SeenEntry } from './director-store'

export const MAX_SEEN = 500
export const SEEN_KEEP_MS = 30 * DAY
export const MAX_SUMMARY_LINES = 5
/** A task stalled this long is worth a notice even without a failure or a question. */
export const LONG_STALL_MINUTES = 120

/**
 * Remembers what this wake looked at. Old entries leave after 30 days; past the compaction
 * share of the cap, the oldest leave until the memory is back to half that share.
 */
export function rememberSeen(
  seen: readonly SeenEntry[],
  looked: readonly DirectorItem[],
  now: Date,
  compactionPercent: number,
): SeenEntry[] {
  const merged = new Map(seen.map((entry) => [entry.sessionId, entry]))

  for (const item of looked) {
    const prior = merged.get(item.sessionId)

    if (!prior || prior.at <= item.attentionAt)
      merged.set(item.sessionId, {
        sessionId: item.sessionId,
        at: item.attentionAt,
        reason: item.reason,
        ...(item.questionId ? { questionId: item.questionId, askedAt: item.askedAt } : {}),
      })
  }
  const kept = [...merged.values()]
    .filter((entry) => now.getTime() - entry.at.getTime() <= SEEN_KEEP_MS)
    .sort((a, b) => b.at.getTime() - a.at.getTime())
  const threshold = Math.floor((MAX_SEEN * compactionPercent) / 100)

  return kept.length > threshold ? kept.slice(0, Math.floor(threshold / 2)) : kept
}

export const toLine = (item: DirectorItem): DirectorLine => ({
  sessionId: item.sessionId,
  title: item.title,
  verdict: item.verdict,
  reason: item.reason,
})

export function summaryLines(
  items: readonly DirectorItem[],
  decided?: DirectorLine,
): DirectorLine[] {
  const lines = items.map(
    (item) => (decided?.sessionId === item.sessionId ? decided : undefined) ?? toLine(item),
  )

  return lines.slice(0, MAX_SUMMARY_LINES)
}

/** Whether this wake deserves a notice: a decision, a failure, or a long stall it had not seen. */
export const worthNotice = (items: readonly DirectorItem[]): boolean =>
  items.some(
    (item) =>
      item.reason === 'decision' ||
      item.reason === 'failed' ||
      item.reason === 'blocked' ||
      (item.reason === 'stalled' && item.idleMinutes >= LONG_STALL_MINUTES),
  )

export function buildSummary(lines: DirectorLine[], now: Date, notice: boolean): DirectorSummary {
  const digest = createHash('sha256')
    .update(JSON.stringify(lines.map((line) => [line.sessionId, line.verdict, line.reason])))
    .update(now.toISOString())
    .digest('hex')
    .slice(0, 24)

  return { id: `director.${digest}`, at: now, lines, notice }
}

/** Rough token estimate for the weekly figure: four characters per token. */
export const estimateTokens = (...texts: string[]): number =>
  Math.ceil(texts.reduce((sum, text) => sum + text.length, 0) / 4)
