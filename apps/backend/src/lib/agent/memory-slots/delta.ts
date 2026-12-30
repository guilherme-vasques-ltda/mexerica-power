// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { recordAgentEvent } from '@/lib/agent/db'

import type { PersonalRecallItem } from '@/lib/agent/memory-slots/types'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

export { skipAutomaticRecall } from '@/mexerica/memory-guidance'
export { recallSubject } from '@/mexerica/memory-recall-subject'

type Batch = { key: string; hashes: string[]; at: number; total: number }
const sent = new WeakMap<TeamSession, Batch>()
const pending = new WeakMap<TeamSession, Batch & { signature: string }>()
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const identity = (s: TeamSession) =>
  hash([s.userId, s.teamId, s.conversationId, s.openabSessionId, s.endpoint.runtimeId])

/** Keep only fingerprints, refreshed after a short window. Never reuse the content on a new turn. */
export function prepareDelta(
  session: TeamSession,
  items: PersonalRecallItem[],
  render: (items: PersonalRecallItem[]) => string | undefined,
) {
  const key = identity(session)
  const previous = sent.get(session)
  const at = Date.now()
  const hashes = items.map(hash)
  const last = previous?.key === key && at - previous.at < 300_000 ? previous.hashes : []
  const selected = items.filter((_, i) => !last.includes(hashes[i]!))
  const block = render(selected)

  pending.set(session, { key, at, signature: hash(block ?? ''), hashes, total: items.length })

  return block
}

/** Commit only after ACP admission. Rejected, cancelled or reattached prompts must be able to retry. */
export function admitDelta(session: TeamSession, block: string | undefined) {
  const batch = pending.get(session)

  pending.delete(session)
  if (!batch || batch.key !== identity(session) || batch.signature !== hash(block ?? '')) return
  const previous = sent.get(session)
  const repeated = previous?.key === batch.key && batch.at - previous.at < 300_000
  const included = batch.hashes.filter((h) => !repeated || !previous.hashes.includes(h)).length

  sent.set(session, { ...batch, at: repeated ? previous.at : batch.at })
  try {
    recordAgentEvent({
      conversationId: session.conversationId,
      userId: session.userId,
      event: 'memory.context',
      data: {
        selected: batch.total,
        included,
        estimatedTokens: Math.ceil((block?.length ?? 0) / 4),
      },
    })
  } catch {
    /* Metrics cannot change turn admission. */
  }
}
