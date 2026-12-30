// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { redactSecrets } from '@/lib/secrets/scan'

import { allows, digest } from './settings'
import { ownedPrivateTask } from './tasks'

import type { Owner, Preferences } from './settings'
import type { AgentMessage } from '@/lib/agent/db/shared'
import type { ClientSession, ObjectId } from 'mongodb'

export type Pointer = { id: ObjectId; hash: string }
export type Quote = { pointer: Pointer; sessionId: string; at: Date; text: string }

const sensitive = [
  /\b(?:sa[uú]de|relig\p{L}*|pol[ií]tic\p{L}*|partido)\b/iu,
  /\b(?:senhas?|passwords?|tokens?|chaves?|segredo|secret)\b/iu,
  /\b(?:health|medical|sexual\p{L}*|race|ethnic\p{L}*|diagn[oó]s\p{L}*)\b/iu,
  /\b(?:cpf|cnpj|passport|endere[cç]o|address|conta banc[aá]ria|bank|credit card|cart[aã]o)\b/iu,
  /[\p{Cf}\p{Cc}\p{Cs}\p{Default_Ignorable_Code_Point}<>@]|\d{7}|:\/\//u,
  /\p{Nd}(?:[ ().+-]*\p{Nd}){9}/u,
]

export function attestedOwner(row: AgentMessage, userId: string): boolean {
  const raw = row.metadata
  const meta = parseMessageMetadata(raw)

  if (!raw || meta?.source !== 'nuphos' || meta.sender.type !== 'user' || meta.sender.id !== userId)
    return false

  // Parsing can omit malformed attribution fields. Reject them even on the raw record.
  return (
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
    sensitive.some((pattern) => pattern.test(normalized)) ||
    /^(?:[/"'“`#]|https?)/iu.test(normalized) ||
    normalized.endsWith('?') ||
    (await redactSecrets(text)).matches.length
  )
    return false

  return text === normalized || !(await redactSecrets(normalized)).matches.length
}

/** A short, complete utterance. Do not turn a quoted passage, a synthetic turn,
 * an imported claim or the contents of a file into a person's statement. */
async function quote(row: AgentMessage, userId: string): Promise<Quote | undefined> {
  if (
    !row._id ||
    row.userId !== userId ||
    row.role !== 'user' ||
    row.origin ||
    row.turnKind ||
    row.turnOrigin ||
    !attestedOwner(row, userId) ||
    row.parts.length !== 1
  )
    return
  const p = row.parts[0] as { type?: unknown; text?: unknown } | null

  if (p?.type !== 'text' || typeof p.text !== 'string') return
  const text = p.text.trim()

  if (!(await safeQuoteText(text))) return

  return {
    pointer: { id: row._id, hash: digest(row.messageId, row.sessionId, row.createdAt, text) },
    sessionId: row.sessionId,
    at: row.createdAt,
    text,
  }
}

export async function collectQuotes(owner: Owner, prefs: Preferences, sources: string[]) {
  const recent = await agentConversations()
    .find(
      { userId: owner.userId, teamId: owner.teamId, botTopicOf: { $exists: false } },
      { projection: { sessionId: 1 }, maxTimeMS: 500 },
    )
    .sort({ lastActiveAt: -1, _id: -1 })
    .limit(6)
    .toArray()
  const sessions = new Set([...sources, ...recent.map((t) => t.sessionId)])
  const result: Quote[] = []

  for (const sessionId of sessions) {
    if (!allows(prefs, sessionId) || !(await ownedPrivateTask(owner, sessionId))) continue
    const rows = await agentMessages()
      .find({ userId: owner.userId, sessionId, role: 'user' }, { maxTimeMS: 500 })
      .sort({ index: -1 })
      .limit(16)
      .toArray()

    for (const row of rows) {
      const item = await quote(row, owner.userId)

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
) {
  const rows = await agentMessages()
    .find(
      { userId: owner.userId, _id: { $in: refs.map((r) => r.id) } },
      { session, maxTimeMS: 500 },
    )
    .toArray()
  const out: Quote[] = []

  for (const ref of refs) {
    const row = rows.find((m) => m._id.equals(ref.id))

    if (!row || !allows(prefs, row.sessionId) || !(await ownedPrivateTask(owner, row.sessionId)))
      return
    const item = await quote(row, owner.userId)

    if (item?.pointer.hash !== ref.hash) return
    out.push(item)
  }

  return out
}
