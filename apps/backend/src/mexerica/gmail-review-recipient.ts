// Evidence for the owner only. The proposing Agent never supplies the source and
// a match never grants permission. Keep just the observations with the proposal.
import { config } from '@/config'
import { agentMessages } from '@/lib/agent/db/shared'

import { readOutsideEvidence } from './destinations/store'
import { mongoHumanTurnStore } from './device-apps/human-turn'
import { typedByPerson } from './device-apps/live-turn'
import { before } from './gmail-review-deadline'

import type { ReadFrom } from './destinations/store'
import type { OriginBinding, RecipientSource } from './gmail-review-types'

type Origin = Pick<OriginBinding, 'sid' | 'own' | 'sub' | 'hum' | 'jti'>
type Message = { metadata?: unknown; parts: unknown[] }
type Evidence = {
  turn: (session: string, owner: string) => Promise<{ jti?: string; messageId: string } | null>
  message: (session: string, owner: string, messageId: string) => Promise<Message | null>
  outside: (owner: string, addresses: string[]) => Promise<{ from: ReadFrom; expiresAt?: Date }[]>
}

const live: Evidence = {
  turn: (session, owner) => mongoHumanTurnStore().turn(session, owner),
  message: (sessionId, userId, messageId) =>
    agentMessages().findOne(
      {
        sessionId,
        userId,
        messageId,
        role: 'user',
        moderationRemovedAt: { $exists: false },
        textRemovedAt: { $exists: false },
      },
      { projection: { metadata: 1, parts: 1 } },
    ),
  outside: readOutsideEvidence,
}

// Match a whole literal mailbox. Gmail accepts punctuation such as ! in the local
// part, so "ana@example.test" cannot be credited for "jo!ana@example.test".
const mailbox = /[\p{L}\p{N}!#$%&'*+/=?^_`{|}~@.-]/u
const domain = /[\p{L}\p{N}@_-]/u

function hasAddress(text: string, address: string): boolean {
  const written = text
    .replace(/<untrusted_browser_page>[\s\S]*?<\/untrusted_browser_page>/giu, ' ')
    .toLowerCase()

  if (/<untrusted[_>]/u.test(written)) return false
  for (
    let start = written.indexOf(address);
    start >= 0;
    start = written.indexOf(address, start + 1)
  ) {
    const end = start + address.length

    if (mailbox.test(written[start - 1] ?? '')) continue
    if (domain.test(written[end] ?? '')) continue
    if (written[end] === '.' && domain.test(written[end + 1] ?? '')) continue

    return true
  }

  return false
}

async function inRequest(origin: Origin, address: string, deps: Evidence): Promise<boolean> {
  if (!origin.hum || origin.sub !== origin.own) return false
  const turn = await deps.turn(origin.sid, origin.own)

  if (!turn || turn.jti !== origin.jti) return false
  const message = await deps.message(origin.sid, origin.own, turn.messageId)

  if (!message || !typedByPerson(message.metadata, origin.own)) return false

  return message.parts.some((part) => {
    const { type, text } = (part ?? {}) as { type?: unknown; text?: unknown }

    return type === 'text' && typeof text === 'string' && hasAddress(text, address)
  })
}

export async function recipientSource(
  origin: Origin,
  to: string,
  deps: Evidence = live,
): Promise<RecipientSource | undefined> {
  if (!config.mexericaOutsideCheck.enabled) return undefined
  const address = to.toLowerCase()
  const clock = { now: Date.now }
  const deadline = clock.now() + 1000
  const outsideLookup = Promise.resolve().then(() => deps.outside(origin.own, [address]))
  // One unavailable observation must not hide the other or delay it past the deadline.
  const [message, [seen]] = await Promise.all([
    before(clock, deadline, inRequest(origin, address, deps)).catch(() => false),
    before(clock, deadline, outsideLookup).catch(() => []),
  ])
  // The destination register records where this account saw the address, not
  // necessarily in this conversation or as the cause of this particular send.
  const outside =
    seen && (!seen.expiresAt || seen.expiresAt.getTime() > clock.now()) ? seen.from : undefined

  return { message, ...(outside ? { outside } : {}) }
}
