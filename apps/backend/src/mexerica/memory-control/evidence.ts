// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { redactSecrets } from '@/lib/secrets/scan'

import { reviewFact, stillCurrent } from './review-fact'
import { allows, digest } from './settings'
import { privateReviewTask } from './tasks'

import type { Owner, Preferences } from './settings'
import type { AgentMessage } from '@/lib/agent/db/shared'
import type { ClientSession, ObjectId } from 'mongodb'

// Initial database inserts can omit the edit timestamp.
type ReviewRow = Omit<AgentMessage, 'updatedAt'> & Partial<Pick<AgentMessage, 'updatedAt'>>

export type Pointer = { id: ObjectId; hash: string }
export type Quote = {
  pointer: Pointer
  sessionId: string
  at: Date
  text: string
}

const sensitive = [
  /\b(?:sa[uú]de|relig\p{L}*|pol[ií]tic\p{L}*|partido)\b/iu,
  /\b(?:senhas?|passwords?|tokens?|chaves?|segredo|secret)\b/iu,
  /\b(?:health|medical|sexual\p{L}*|race|ethnic\p{L}*|diagn[oó]s\p{L}*)\b/iu,
  /\b(?:cpf|cnpj|passport|endere[cç]o|address|conta banc[aá]ria|bank|credit card|cart[aã]o)\b/iu,
  /[\p{Cf}\p{Cc}\p{Cs}\p{Default_Ignorable_Code_Point}<>@]|\d{7}|:\/\//u,
  /\p{Nd}(?:[ ().+-]*\p{Nd}){9}/u,
]

export const sensitiveText = (text: string) => sensitive.some((pattern) => pattern.test(text))

export function attestedOwner(row: ReviewRow, userId: string): boolean {
  const raw = row.metadata
  const meta = parseMessageMetadata(raw)

  if (!raw || meta?.source !== 'nuphos' || meta.sender.type !== 'user' || meta.sender.id !== userId)
    return false

  // Parsing can omit malformed attribution fields. Reject them even on the raw record.
  return (
    !raw.sender?.removed &&
    !raw.botTopicRelay &&
    !raw.channelPost &&
    !raw.unattested &&
    !raw.cliTokenId &&
    !raw.sourceSessionId &&
    !raw.sender.onBehalfOf &&
    !raw.requestId &&
    !raw.replyTo
  )
}

async function safeQuoteText(text: string): Promise<boolean> {
  if (text.length < 8 || text.length > 400) return false
  const normalized = text.normalize('NFKC')

  if (
    sensitiveText(normalized) ||
    /^(?:[/"'“`#]|https?)/iu.test(normalized) ||
    normalized.endsWith('?') ||
    (await redactSecrets(text)).matches.length
  )
    return false

  return text === normalized || !(await redactSecrets(normalized)).matches.length
}

/** A short, complete utterance. Do not turn a quoted passage, a synthetic turn,
 * an imported claim or the contents of a file into a person's statement. */
export async function reviewQuote(
  row: ReviewRow,
  owner: Owner,
  versioned = true,
): Promise<Quote | undefined> {
  if (
    !row?._id ||
    row.userId !== owner.userId ||
    row.role !== 'user' ||
    row.origin ||
    (versioned &&
      (row.replyOrigin || row.botReplyTurn || row.metadata?.guest || row.metadata?.askedFrom)) ||
    row.turnKind ||
    row.turnOrigin ||
    row.moderationRemovedAt ||
    row.textRemovedAt ||
    !attestedOwner(row, owner.userId) ||
    !Array.isArray(row.parts) ||
    row.parts.length !== 1 ||
    (versioned &&
      (!row.messageId ||
        !row.sessionId ||
        !(row.createdAt instanceof Date) ||
        !Number.isFinite(row.createdAt.getTime()) ||
        (row.updatedAt !== undefined &&
          (!(row.updatedAt instanceof Date) || !Number.isFinite(row.updatedAt.getTime())))))
  )
    return
  const p = row.parts[0] as { type?: unknown; text?: unknown } | null

  if (p?.type !== 'text' || typeof p.text !== 'string') return
  const text = p.text.trim()

  if (!(await safeQuoteText(text))) return

  return {
    // Keep the original pointer shape for the shared callers. Earlier hashes
    // cannot establish the author or edit version and must be attested afresh.
    pointer: {
      id: row._id,
      hash: !versioned
        ? digest(row.messageId, row.sessionId, row.createdAt, text)
        : digest(
            'review.quote.v2',
            owner.teamId,
            owner.userId,
            row.sessionId,
            row._id,
            row.messageId,
            row.metadata?.sender.id,
            row.metadata?.source,
            row.metadata?.sentAt,
            row.index,
            row.createdAt,
            // A first write can lack an edit stamp. Bind that state explicitly:
            // adding or removing a revision must invalidate the prior citation.
            row.updatedAt === undefined ? ['initial', row.createdAt] : ['edited', row.updatedAt],
            p.text,
          ),
    },
    sessionId: row.sessionId,
    at: row.createdAt,
    text,
  }
}

export async function collectQuotes(
  owner: Owner,
  prefs: Preferences,
  sources: string[],
  night?: { start: Date; end: Date },
  session?: ClientSession,
  versioned = false,
) {
  const recent = await agentConversations()
    .find(
      {
        userId: owner.userId,
        teamId: owner.teamId,
        botTopicOf: { $exists: false },
        ...(night ? { lastActiveAt: { $gte: night.start } } : {}),
      },
      { projection: { sessionId: 1 }, maxTimeMS: 500, session },
    )
    .sort({ lastActiveAt: -1, _id: -1 })
    .limit(6)
    .toArray()
  const sessions = new Set([...sources, ...recent.map((t) => t.sessionId)])
  const result: Quote[] = []

  for (const sessionId of sessions) {
    if (!allows(prefs, sessionId) || !(await privateReviewTask(owner, sessionId))) continue
    const rows = await agentMessages()
      .find(
        {
          userId: owner.userId,
          sessionId,
          role: 'user',
          ...(night ? { createdAt: { $lt: night.end } } : {}),
        },
        { maxTimeMS: 500, session },
      )
      .sort({ index: -1 })
      .limit(16)
      .toArray()

    for (const row of rows) {
      const item = await reviewQuote(row, owner, versioned)

      if (item) result.push(item)
    }
  }

  return result.sort((a, b) => a.at.getTime() - b.at.getTime())
}

export async function verifiedQuotes(
  owner: Owner,
  prefs: Preferences,
  refs: Pointer[],
  session?: ClientSession,
  versioned = false,
) {
  if (versioned && new Set(refs.map((ref) => ref.id.toHexString())).size !== refs.length) return
  const rows = await agentMessages()
    .find(
      { userId: owner.userId, _id: { $in: refs.map((r) => r.id) } },
      { session, maxTimeMS: 500 },
    )
    .toArray()
  const out: Quote[] = []

  for (const ref of refs) {
    const row = rows.find((m) => m._id.equals(ref.id))

    if (!row || !allows(prefs, row.sessionId) || !(await privateReviewTask(owner, row.sessionId)))
      return
    const item = await reviewQuote(row, owner, versioned)

    if (item?.pointer.hash !== ref.hash) return
    out.push(item)
  }

  return out
}

export async function collectReviewQuotes(
  owner: Owner,
  prefs: Preferences,
  sources: string[],
  night?: { start: Date; end: Date },
) {
  return collectQuotes(owner, prefs, sources, night, undefined, true)
}

/** Re-read evidence and later owner statements in the decision snapshot.
 * Never include uncited statements in the card or its replacement text. */
export async function verifiedReviewQuotes(
  owner: Owner,
  prefs: Preferences,
  refs: Pointer[],
  session?: ClientSession,
  confirmed?: Date,
) {
  const cited = await verifiedQuotes(owner, prefs, refs, session, true)

  if (!cited?.length) return
  if (!reviewFact(cited[0]?.text ?? '')) return cited
  const sources = [...new Set(cited.map((q) => q.sessionId))]
  const current = await collectQuotes(owner, prefs, sources, undefined, session, true)

  return stillCurrent(cited, current, new Date(), confirmed) ? cited : undefined
}
