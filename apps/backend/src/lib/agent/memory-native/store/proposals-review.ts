// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { digest } from '@/mexerica/memory-control/settings'

import type { AgentMemoryRecord } from '../types'
import type { ReviewItem } from '@/lib/agent/memory-slots/types-records'
import type { Quote } from '@/mexerica/memory-control/evidence'
import type { Owner } from '@/mexerica/memory-control/settings'

const canonical = (text: string) =>
  text.trim().replace(/\s+/gu, ' ').toLowerCase().replace(/[.!]$/u, '')

function keyOf(text: string) {
  const key = /^([\p{L}\p{N} _-]{3,48})\s*[:=]\s*\S/u.exec(canonical(text))?.[1]?.trim()

  if (key) return key

  return /^(eu prefiro|prefiro|i prefer|meu [\p{L} ]{2,24} é|my [a-z ]{2,24} is) /u.exec(
    canonical(text),
  )?.[1]
}

function draft(
  row: AgentMemoryRecord,
  kind: ReviewItem['kind'],
  quotes: Quote[],
  other?: AgentMemoryRecord,
) {
  return {
    memoryId: row._id.toHexString(),
    revision: row.revision ?? 0,
    kind,
    ...(other ? { otherId: other._id.toHexString(), otherRevision: other.revision ?? 0 } : {}),
    refs: quotes.map((q) => q.pointer),
  }
}
export type Draft = ReturnType<typeof draft>
export type Proposal = Draft &
  Owner & { _id: string; state: 'pending' | 'dismissed' | 'candidate'; createdAt: Date }
export const proposalId = (owner: Owner, item: Draft) => digest(owner.userId, owner.teamId, item)

/** Require a literal owner source in the originating task before applying any
 * rule. Only proposed replacements from a later matching key are considered. */
export function propose(
  row: AgentMemoryRecord,
  rows: AgentMemoryRecord[],
  quotes: Quote[],
): Draft | undefined {
  const original = quotes.find(
    (q) => q.sessionId === row.conversationId && q.text === row.text.trim(),
  )

  if (!original) return
  const old = canonical(row.text)
  const newer = rows.find(
    (other) =>
      other._id.toHexString() > row._id.toHexString() &&
      canonical(other.text) === old &&
      other.feedback !== 'wrong' &&
      (!other.validUntil || other.validUntil > new Date()),
  )
  const second =
    newer &&
    quotes.find((q) => q.sessionId === newer.conversationId && q.text === newer.text.trim())

  if (newer && second) return draft(row, 'duplicate', [original, second], newer)

  const key = keyOf(old)
  const updates =
    key && quotes.filter((q) => q.at > row.updatedAt && q.at > original.at && keyOf(q.text) === key)
  const latest = updates && updates.at(-1)

  if (latest && canonical(latest.text) !== old) {
    const repeat = updates?.find((q) => q !== latest && q.text === latest.text)

    return repeat
      ? draft(row, 'correction', [original, repeat, latest])
      : draft(row, 'conflict', [original, latest])
  }
  const last = Math.max(row.updatedAt.getTime(), row.lastFetchedAt?.getTime() ?? 0)

  if ((row.validUntil && row.validUntil <= new Date()) || last < Date.now() - 180 * 86400000)
    return draft(row, 'stale', [original])
  const again = quotes.find((q) => q.sessionId !== original.sessionId && q.text === original.text)

  if (again && row.feedback !== 'wrong') return draft(row, 'recurring', [original, again])
}

export function asItem(p: Proposal, quotes: Quote[]): ReviewItem {
  const suggested = p.kind === 'correction' || p.kind === 'conflict'

  return {
    id: p._id,
    kind: p.kind,
    revision: p.revision,
    memoryId: p.memoryId,
    ...(p.otherId ? { otherId: p.otherId } : {}),
    evidence: quotes.map((q) => q.text),
    ...(suggested ? { suggestedText: quotes.at(-1)!.text } : {}),
  }
}
