// What verifies a conversation's audit rows once some of them are gone: the oldest ones past
// AGENT_JOURNAL_RETENTION_DAYS, and those of an erased person or team.
import type { JournalDoc } from '@/lib/journal'

/** What stays where an erased row was while others' rows need it: its place and its hashes. */
export type ErasedLink = { seq: number; prevHash: string; entryHash: string; erased: true }
export type ChainStart = { seq: number; entryHash: string }
type Row = JournalDoc | (ErasedLink & Pick<JournalDoc, 'sessionId' | 'ts' | 'expiresAt'>)

const isErased = (row: Row): row is Exclude<Row, JournalDoc> => 'erased' in row

/**
 * One conversation's rows, oldest first. Only a row that carries a deadline may start the chain
 * past its beginning: without one nothing expires, so a missing beginning is a deletion.
 */
export function chainOf(rows: JournalDoc[]) {
  const stored: Row[] = rows
  const first = rows[0]

  return {
    docs: stored.filter((row): row is JournalDoc => !isErased(row)),
    erased: stored.filter(isErased).map(({ seq, prevHash, entryHash }): ErasedLink => ({
      seq,
      prevHash,
      entryHash,
      erased: true,
    })),
    startsAfter:
      first?.expiresAt && first.seq > 1
        ? ({ seq: first.seq - 1, entryHash: first.prevHash } satisfies ChainStart)
        : undefined,
  }
}
