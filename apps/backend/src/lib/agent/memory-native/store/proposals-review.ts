// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { canonicalReviewText as canonical } from '@/mexerica/memory-control/review-policy'
import { digest } from '@/mexerica/memory-control/settings'

import { confirmedAt } from '../freshness'

import type { AgentMemoryRecord } from '../types'
import type { ReviewItem } from '@/lib/agent/memory-slots/types-records'
import type { Quote } from '@/mexerica/memory-control/evidence'
import type { Owner } from '@/mexerica/memory-control/settings'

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
export const proposalId = (owner: Owner, item: Draft | SimilarDraft) =>
  digest(owner.userId, owner.teamId, item)

type MemoryRef = { memoryId: string; revision: number }
export type SimilarDraft = MemoryRef & {
  kind: 'similar'
  otherId: string
  otherRevision: number
  refs: [MemoryRef, MemoryRef]
}

/** Contract only: nothing queues it yet, and ReviewItem does not know this kind.
 * Same pair and revisions, same key in either order; a new revision is a new key. */
export function similarDraft(a: MemoryRef, b: MemoryRef): SimilarDraft {
  const [first, second] = a.memoryId < b.memoryId ? [a, b] : [b, a]
  const ref = ({ memoryId, revision }: MemoryRef) => ({ memoryId, revision })

  return {
    ...ref(first),
    kind: 'similar',
    otherId: second.memoryId,
    otherRevision: second.revision,
    refs: [ref(first), ref(second)],
  }
}

function afterHumanEdit(row: AgentMemoryRecord, q: Quote) {
  return row.origin !== 'human' || q.at > confirmedAt(row)
}

function findDuplicate(
  row: AgentMemoryRecord,
  rows: AgentMemoryRecord[],
  quotes: Quote[],
  now: Date,
) {
  const old = canonical(row.text)

  for (const other of rows) {
    if (
      other._id.toHexString() <= row._id.toHexString() ||
      canonical(other.text) !== old ||
      other.disabledAt ||
      other.forgottenAt ||
      other.feedback === 'wrong' ||
      (other.validUntil && other.validUntil <= now)
    )
      continue
    const second = quotes.find(
      (q) =>
        q.sessionId === other.conversationId &&
        q.text === other.text.trim() &&
        afterHumanEdit(row, q) &&
        afterHumanEdit(other, q),
    )

    if (second) return { other, second }
  }
}

function findUpdate(row: AgentMemoryRecord, original: Quote, quotes: Quote[]): Draft | undefined {
  const old = canonical(row.text)
  const key = keyOf(old)

  if (!key) return
  const updates = quotes.filter(
    (q) =>
      q.at > confirmedAt(row) && q.at.getTime() > original.at.getTime() && keyOf(q.text) === key,
  )
  const latest = updates.at(-1)

  if (!latest || canonical(latest.text) === old) return
  const repeat = updates.find((q) => q !== latest && q.text === latest.text)

  return repeat
    ? draft(row, 'correction', [original, repeat, latest])
    : draft(row, 'conflict', [original, latest])
}

function isStaleRecord(row: AgentMemoryRecord, now: Date) {
  const last = Math.max(confirmedAt(row).getTime(), row.lastFetchedAt?.getTime() ?? 0)

  return (
    (row.validUntil !== undefined && row.validUntil <= now) || last < now.getTime() - 180 * 86400000
  )
}

/** Require a literal owner source in the originating task before applying any
 * rule. Only proposed replacements from a later matching key are considered. */
export function propose(
  row: AgentMemoryRecord,
  rows: AgentMemoryRecord[],
  quotes: Quote[],
  now = new Date(),
): Draft | undefined {
  if (!row.conversationId || row.disabledAt || row.forgottenAt || row.feedback === 'wrong') return
  const ordered = [...quotes].sort((a, b) => a.at.getTime() - b.at.getTime())
  const originals = ordered.filter(
    (q) => q.sessionId === row.conversationId && q.text === row.text.trim(),
  )
  const original = originals[0]

  if (!original) return
  const duplicate = findDuplicate(row, rows, ordered, now)

  if (duplicate) return draft(row, 'duplicate', [original, duplicate.second], duplicate.other)
  const update = findUpdate(row, original, ordered)

  if (update) return update
  if (isStaleRecord(row, now)) {
    const staleQuote = originals.find((q) => afterHumanEdit(row, q))

    if (staleQuote) return draft(row, 'stale', [staleQuote])
  }
  const again = ordered.find(
    (q) => q.sessionId !== original.sessionId && q.text === original.text && afterHumanEdit(row, q),
  )

  if (again) return draft(row, 'recurring', [original, again])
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
