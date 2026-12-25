// What the support chat and the server agree on (MEP-1970). The server announces it as
// `supportChat` on /agent/mexerica-support/capabilities; an older one announces nothing and the app
// shows nothing.

export const SUPPORT_CHAT_VERSION = 1
/** A message's longest text, the same as the server's. */
export const SUPPORT_TEXT_MAX = 4_000

export const SUPPORT_TICKET_STATUSES = ['new', 'in_review', 'resolved'] as const
export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number]

export type SupportTicketRow = {
  id: string
  title: string
  status: SupportTicketStatus
  updatedAt: string
  /** The team wrote something the person has not opened yet. */
  unread: boolean
}
export type SupportChatMessage = { id: string; from: 'person' | 'team'; text: string; at: string }
export type SupportTicket = SupportTicketRow & {
  messages: SupportChatMessage[]
  /** Older messages exist and are not shown. */
  truncated: boolean
}
/** `clientId` names what is being sent: the same one sent again is kept once. */
export type SupportDraft = { clientId: string; text: string }

const ID = /^[0-9a-f]{24}$/u
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu

const record = (value: unknown) =>
  (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
const isTime = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value))

export const isSupportTicketId = (value: unknown): value is string =>
  typeof value === 'string' && ID.test(value)

export function supportChatReady(capabilities: unknown): boolean {
  const version = record(capabilities).supportChat

  return typeof version === 'number' && Number.isInteger(version) && version >= SUPPORT_CHAT_VERSION
}

function parseRow(value: unknown): SupportTicketRow | null {
  const row = record(value)

  if (!isSupportTicketId(row.id) || typeof row.title !== 'string' || !isTime(row.updatedAt))
    return null

  return {
    id: row.id,
    title: row.title,
    // A state this app does not know yet still means the conversation is going on.
    status: SUPPORT_TICKET_STATUSES.find((status) => status === row.status) ?? 'in_review',
    updatedAt: row.updatedAt,
    unread: row.unread === true,
  }
}

export function parseSupportTickets(value: unknown): SupportTicketRow[] {
  const { tickets } = record(value)

  if (!Array.isArray(tickets)) throw new Error('Invalid support conversations')

  return tickets.map(parseRow).filter((row): row is SupportTicketRow => row !== null)
}

export function parseSupportTicket(value: unknown): SupportTicket {
  const row = parseRow(value)
  const { messages, truncated } = record(value)

  if (!row || !Array.isArray(messages)) throw new Error('Invalid support conversation')

  return {
    ...row,
    truncated: truncated === true,
    messages: messages.flatMap((entry) => {
      const { id, from, text, at } = record(entry)

      return isSupportTicketId(id) &&
        (from === 'person' || from === 'team') &&
        typeof text === 'string' &&
        isTime(at)
        ? [{ id, from, text, at }]
        : []
    }),
  }
}

/** The draft as it leaves, with nothing beside its two fields; throws on anything else. */
export function supportDraft(value: unknown): SupportDraft {
  const { clientId, text } = record(value)
  const clean = typeof text === 'string' ? text.trim() : ''

  if (typeof clientId !== 'string' || !UUID.test(clientId)) throw new Error('Invalid message')
  if (!clean || clean.length > SUPPORT_TEXT_MAX) throw new Error('Invalid message')

  return { clientId, text: clean }
}
