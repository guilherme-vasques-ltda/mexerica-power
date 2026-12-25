import { config } from '@/config'
import { db } from '@/lib/db'
import {
  JOURNAL_COLLECTION,
  canonicalize,
  ensureJournalIndexes,
  hmacSha256Hex,
  toStorableJson,
} from '@/lib/journal'

import type { JournalDoc, JsonValue } from '@/lib/journal'
import type { Collection } from 'mongodb'

/**
 * The calls "Mutations only" shows: what changes files, runs commands, or sends something out.
 * A runtime that names no tool of its own is journaled under the name of its call's kind (turn.ts).
 */
export const MUTATING_TOOL_NAMES = [
  'bash',
  'Bash',
  'Edit',
  'MultiEdit',
  'Write',
  'NotebookEdit',
  'Delete',
  'Move',
  'database_change_execute',
  'slack_reply',
  'slack_react',
  'slack_post',
] as const

export const INPUT_PREVIEW_CHARS = 4000
export const OUTPUT_PREVIEW_CHARS = 400

let journalCollection: Collection<JournalDoc> | null = null
let indexesEnsured: Promise<void> | null = null

/**
 * The unique indexes ((sessionId, seq) and eventId) ARE the chain/idempotency
 * guarantees, so no write may proceed before they exist — callers await this.
 * A failed ensure resets so the next call retries instead of caching failure.
 */
export async function getJournalCollection(): Promise<Collection<JournalDoc>> {
  if (!journalCollection) {
    journalCollection = db().collection<JournalDoc>(JOURNAL_COLLECTION)
  }
  if (!indexesEnsured) {
    indexesEnsured = ensureJournalIndexes(journalCollection).catch((err: unknown) => {
      indexesEnsured = null
      throw err
    })
  }
  await indexesEnsured

  return journalCollection
}

/**
 * Canonical JSON for hashing; falls back to JSON.stringify for exotic values.
 * Values are BSON-normalized first so the hash covers exactly what the store
 * round-trips — callers persisting a display copy must store the returned
 * `value`, never the original.
 */
export function stableSerialize(value: unknown): {
  text: string
  alg: 'jcs' | 'json'
  value: JsonValue
} {
  const storable = toStorableJson(value)

  try {
    return { text: canonicalize(storable), alg: 'jcs', value: storable }
  } catch {
    try {
      return {
        text: JSON.stringify(storable) ?? scalarText(storable),
        alg: 'json',
        value: storable,
      }
    } catch {
      return { text: scalarText(storable), alg: 'json', value: storable }
    }
  }
}

// Reached only once both canonicalize and JSON.stringify have thrown, which
// for a JsonValue means a cycle. `String()` on a cyclic array throws rather
// than degrading, so the container case gets a fixed marker.
function scalarText(value: JsonValue): string {
  return typeof value === 'object' && value !== null ? '[unserializable]' : String(value)
}

export function fingerprint(original: string): Record<string, JsonValue> {
  const key = config.journal.hmacKey

  if (!key) return {}

  return {
    inputHmac: hmacSha256Hex(key, original),
    hmacKeyId: config.journal.hmacKeyId,
    hmacKeyVersion: config.journal.hmacKeyVersion,
  }
}
