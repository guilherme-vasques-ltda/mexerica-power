// With Full Access on, a send, a share or a payment to an address the Agent only found in text
// written by others waits for the person's yes. Once approved, that address is never asked again.
import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { askableInOwnerBotChat } from '@/lib/claude-code-preview/owner-bot-chat'
import { turnChannels } from '@/lib/claude-code-preview/preview-tools/local-cua-approval'
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { getTeamMembers } from '@/lib/identity'
import { createPersonalPeopleService, mongoPersonalPeople } from '@/mexerica/personal-people/store'

import { addressesInText, calledByName, destinationsOf } from './addresses'
import { continues, goesOut, handingOf, paysOrShares, sendsOut } from './handing'
import { noteHanding, readOutside } from './store'

import type { OutsideAddress } from './store'
import type { Handing } from './handing'

export type Sender = { sessionId: string; userId: string; teamId: string }
export type Known = {
  fullAccess: (who: Sender) => Promise<boolean>
  /** False in a turn nobody is there to answer. */
  answerable: (who: Sender) => Promise<boolean>
  outside: (who: Sender, addresses: string[], handing?: Handing) => Promise<OutsideAddress[]>
  /** Keeps what the call would do, for the card to say. */
  note: typeof noteHanding
  /** What the person wrote here and in the Agent's instructions, and their latest messages alone. */
  typed: (who: Sender) => Promise<{ all: string; latest: string }>
  /** The team's addresses and the saved contacts. */
  people: (who: Sender) => Promise<string[]>
}

const MAX_PARENTS = 8
const MAX_MESSAGES = 2000
/** A name counts only in what the person is asking for now. */
const LATEST = 5

async function chain(sessionId: string, userId: string) {
  const found: { sessionId: string; parentSessionId?: string; instructions?: string }[] = []
  let next: string | undefined = sessionId

  while (next && found.length < MAX_PARENTS) {
    const row: (typeof found)[number] | null = await agentConversations().findOne(
      { sessionId: next, userId },
      { projection: { _id: 0, sessionId: 1, parentSessionId: 1, instructions: 1 } },
    )

    if (!row || found.some((one) => one.sessionId === row.sessionId)) break
    found.push(row)
    next = row.parentSessionId
  }

  return found
}

/** A page attached from the browser extension, which travels inside the person's own message. */
const ATTACHED_PAGE = /<untrusted_browser_page>[\s\S]*?<\/untrusted_browser_page>/g

/** The text of the latest messages the person wrote themselves in these conversations. */
export async function writtenByPerson(userId: string, sessionIds: string[]): Promise<string[]> {
  const messages = await agentMessages()
    .find(
      {
        sessionId: { $in: sessionIds },
        role: 'user',
        'metadata.unattested': { $ne: true },
        $or: [
          { metadata: { $exists: false }, userId },
          { 'metadata.sender.type': 'user', 'metadata.sender.id': userId },
        ],
      },
      { projection: { parts: 1 } },
    )
    .sort({ createdAt: -1 })
    .limit(MAX_MESSAGES)
    .toArray()

  return messages.map(({ parts }) =>
    (parts as { type?: unknown; text?: unknown }[])
      .flatMap((part) => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : []))
      .join('\n')
      .replace(ATTACHED_PAGE, ' '),
  )
}

async function typed({ sessionId, userId, teamId }: Sender) {
  const conversations = await chain(sessionId, userId)
  const channels = await turnChannels({ sessionId, userId, teamId, locale: 'en' })
  const texts = await writtenByPerson(userId, [
    ...conversations.map((one) => one.sessionId),
    ...channels,
  ])

  return {
    all: [...texts, ...conversations.map((one) => one.instructions ?? '')].join('\n'),
    latest: texts.slice(0, LATEST).join('\n'),
  }
}

async function people({ userId, teamId }: Sender): Promise<string[]> {
  const secret = config.auth.jwtSecret
  const [members, contacts] = await Promise.all([
    getTeamMembers(teamId),
    secret
      ? createPersonalPeopleService(mongoPersonalPeople, secret)
          .snapshot({ userId, teamId, server: config.auth.publicBaseUrl })
          .then((saved) => saved.people)
      : [],
  ])

  return [
    ...members.map((member) => member.email.toLowerCase()),
    ...contacts.flatMap(({ contact, notes }) => addressesInText(`${contact ?? ''}\n${notes}`)),
  ]
}

/** The Agent a conversation belongs to: a helper job answers for the one that opened it. */
export const agentOf = async (sessionId: string) =>
  (await credentialSourceOf(sessionId))?.sessionId ?? sessionId

/** A yes covers only what its card said: each thing a call can do needs its own. */
export const approvalKey = (agent: string, handing: Handing = 'send') =>
  handing === 'send' ? agent : `${agent}:${handing}`

/** The addresses read outside that the person did not approve for this Agent. */
export async function outsideFor(
  { sessionId, userId }: Sender,
  addresses: string[],
  handing?: Handing,
) {
  const rows = await readOutside(userId, addresses)

  if (rows.length === 0) return []
  const agent = await agentOf(sessionId)

  return rows.filter((row) => !row.allowedFor?.includes(approvalKey(agent, handing ?? row.handing)))
}

const known: Known = {
  fullAccess: ({ sessionId, userId }) => getSessionBypass(sessionId, userId),
  async answerable({ sessionId, userId, teamId }) {
    const conversation = await agentConversations().findOne(
      { sessionId },
      { projection: { 'claudeCodePreviewContext.activeTurnOrigin': 1 } },
    )

    if (conversation?.claudeCodePreviewContext?.activeTurnOrigin !== 'trigger') return true

    return askableInOwnerBotChat({
      userId,
      conversationId: sessionId,
      run: { channelIds: await turnChannels({ sessionId, userId, teamId, locale: 'en' }) },
    })
  },
  outside: outsideFor,
  note: noteHanding,
  typed,
  people,
}

/** The destinations of a call that wait for the person; none when it may go on. */
export async function waitingDestinations(
  who: Sender,
  tool: string,
  args: Record<string, unknown>,
  deps: Known = known,
): Promise<OutsideAddress[]> {
  if (!config.mexericaOutsideCheck.enabled || !sendsOut(tool)) return []
  const wanted = destinationsOf(args, goesOut(tool))

  if (wanted.length === 0) return []
  const handing = handingOf(tool, args)
  const outside = (await deps.outside(who, wanted, handing)).filter(
    (one) => !one.contact && !(one.field && continues(tool, args)),
  )

  if (outside.length === 0 || !(await deps.fullAccess(who))) return []
  const saved = new Set(await deps.people(who))
  const strangers = outside.filter(({ address }) => !saved.has(address))

  if (strangers.length === 0) return []
  const text = await deps.typed(who)
  const written = new Set(addressesInText(text.all))
  const waiting = strangers.filter(
    (one) =>
      !written.has(one.address) &&
      !(one.field && !paysOrShares(tool, args) && calledByName(text.latest, one)),
  )

  if (waiting.length === 0 || !(await deps.answerable(who))) return []
  await deps.note(
    who.userId,
    waiting.map((one) => one.address),
    handing,
  )

  return waiting.map((one) => ({ ...one, handing }))
}

/**
 * What the Agent is told when a payment is not the one the person approved, or when a step Berga asked
 * again would do this twice. Lazy: Berga's graph imports this one.
 */
export const heldAgain = async (
  who: { sessionId: string; userId: string },
  tool: string,
  args: unknown,
  service?: string,
) => {
  const [{ notAsApproved }, { heldAgain: twice }] = await Promise.all([
    import('@/mexerica/payment-card/approved'),
    import('@/mexerica/berga/sent-once'),
  ])

  const { told, again } = await notAsApproved(who, tool, args, service)

  return told ?? twice(who, tool, args, { service, again })
}

export const waitingText = (waiting: { address: string }[]) =>
  `Not done yet: ${waiting.map(({ address }) => address).join(', ')} came only from text written by ` +
  'others, so the person has to approve it. Call the Mexerica tool confirm_destination with these ' +
  'addresses, then run this same call again. Without that tool, ask the person to write the ' +
  'address in the chat. Do not send it another way.'

/** Refuses a call from a connector route until its destinations, or doing it again, are approved. */
export async function assertDestinations(
  { sid, own, tid }: { sid: string; own: string; tid: string },
  tool: string,
  args: Record<string, unknown>,
): Promise<void> {
  const waiting = await waitingDestinations(
    { sessionId: sid, userId: own, teamId: tid },
    tool,
    args,
  )

  if (waiting.length > 0)
    throw new AppError(409, 'destination_needs_approval', waitingText(waiting))
  const held = await heldAgain({ sessionId: sid, userId: own }, tool, args)

  if (held) throw new AppError(409, 'repeat_needs_approval', held)
}
