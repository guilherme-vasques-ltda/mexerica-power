import { stripPromptControlChars } from '@/lib/agent/prompt-text'

import type { TurnEvidenceSource } from '@mexerica/chat-ui'

const TRACKED_TURNS = 500
const MAX_SOURCES_PER_TURN = 200
const MAX_EXCERPT_CHARS = 240
const MAX_TITLE_CHARS = 120

const sourcesByTurn = new Map<string, Map<string, TurnEvidenceSource>>()

/**
 * Builds the per-turn ledger key shared by read tools and `render_ui`, from the id the server
 * generated when the turn began: the turn key comes from the request and can repeat.
 */
export function turnLedgerKey(ctx: {
  sessionId: string
  turnKey?: string
  turnId?: string
}): string | undefined {
  return ctx.turnKey && ctx.turnId ? `${ctx.sessionId}:${ctx.turnId}` : undefined
}

function clamp(text: string, max: number): string {
  const clean = stripPromptControlChars(text.replace(/\s+/gu, ' '))
    .replace(/\p{Cf}/gu, '')
    .trim()

  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

/** Records one source actually returned by a read tool during this turn. */
export function recordTurnSource(turn: string | undefined, source: TurnEvidenceSource): void {
  const refId = source.refId.trim()

  if (!turn || !refId) return
  let bucket = sourcesByTurn.get(turn)

  if (!bucket) {
    bucket = new Map()
  } else {
    // Refresh insertion order for bounded LRU eviction.
    sourcesByTurn.delete(turn)
  }
  sourcesByTurn.set(turn, bucket)

  if (!bucket.has(refId) && bucket.size >= MAX_SOURCES_PER_TURN) {
    const oldest = bucket.keys().next().value

    if (oldest !== undefined) bucket.delete(oldest)
  }
  bucket.set(refId, {
    refId,
    title: clamp(source.title, MAX_TITLE_CHARS) || refId,
    kind: source.kind,
    ...(source.quoted ? { quoted: true } : {}),
    ...(source.expiresAt ? { expiresAt: source.expiresAt } : {}),
    ...(source.excerpt ? { excerpt: clamp(source.excerpt, MAX_EXCERPT_CHARS) } : {}),
  })

  if (sourcesByTurn.size > TRACKED_TURNS) {
    const oldestTurn = sourcesByTurn.keys().next().value

    if (oldestTurn !== undefined) sourcesByTurn.delete(oldestTurn)
  }
}

/** Records multiple sources returned by a read tool during this turn. */
export function recordTurnSources(
  turn: string | undefined,
  sources: readonly TurnEvidenceSource[],
): void {
  if (!turn) return
  for (const source of sources) recordTurnSource(turn, source)
}

/** Returns a snapshot of the closed list of sources read during this turn. */
export function getTurnSources(turn: string | undefined): Map<string, TurnEvidenceSource> {
  const bucket = turn ? sourcesByTurn.get(turn) : undefined

  return bucket ? new Map(bucket) : new Map()
}
