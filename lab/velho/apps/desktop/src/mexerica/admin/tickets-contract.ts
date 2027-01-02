import { list, record, str } from './parse.ts'

const ID = /^[a-f0-9]{24}$/

export const FIXED_IN = /^\d{1,4}\.\d{1,4}\.\d{1,6}$/u

export const TICKET_STATUSES = ['new', 'in_review', 'resolved'] as const
export type TicketStatus = (typeof TICKET_STATUSES)[number]

/** A problem a person sent to the team from a chat, as Management lists it. */
export type SupportTicket = {
  id: string
  kind: 'bug' | 'feature'
  origin: 'bot' | 'dev' | 'moderation'
  title: string
  description: string
  steps?: string
  runtime?: string
  client?: string
  platform?: string
  status: TicketStatus
  /** The app version the team fixed it in. */
  fixedIn?: string
  /** How many screenshots came with it. */
  images?: number
  userId: string
  sentAt: string
  issue?: { identifier: string; url: string }
}

export type TicketsPage = { tickets: SupportTicket[]; next: string | null }

/** The route the reports list reads, with only its own fixed parameters. */
export function ticketsPath(op: { status?: TicketStatus; before?: string }): string {
  if (op.status !== undefined && !TICKET_STATUSES.includes(op.status))
    throw new Error('Invalid status')
  if (op.before !== undefined && !ID.test(op.before)) throw new Error('Invalid page')
  const query = new URLSearchParams({
    ...(op.status ? { status: op.status } : {}),
    ...(op.before ? { before: op.before } : {}),
  }).toString()

  return query ? `/admin/mexerica/support-tickets?${query}` : '/admin/mexerica/support-tickets'
}

const optional = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

export function parseTicket(value: unknown): SupportTicket | null {
  const row = record(value)
  const status = TICKET_STATUSES.find((entry) => entry === row.status)
  const issue = record(row.issue)

  if (typeof row.id !== 'string' || !ID.test(row.id) || !status) return null

  return {
    id: row.id,
    kind: row.kind === 'feature' ? 'feature' : 'bug',
    origin: row.origin === 'dev' || row.origin === 'moderation' ? row.origin : 'bot',
    title: str(row.title),
    description: str(row.description),
    steps: optional(row.steps),
    runtime: optional(row.runtime),
    client: optional(row.client),
    platform: optional(row.platform),
    status,
    ...(typeof row.fixedIn === 'string' && FIXED_IN.test(row.fixedIn)
      ? { fixedIn: row.fixedIn }
      : {}),
    ...(typeof row.images === 'number' && Number.isInteger(row.images) && row.images > 0
      ? { images: Math.min(row.images, 3) }
      : {}),
    userId: str(row.userId),
    sentAt: str(row.sentAt),
    ...(typeof issue.identifier === 'string' &&
    typeof issue.url === 'string' &&
    issue.url.startsWith('https://')
      ? { issue: { identifier: issue.identifier, url: issue.url } }
      : {}),
  }
}

export function parseTickets(value: unknown): TicketsPage {
  const body = record(value)
  const next = body.next

  return {
    tickets: list(body.tickets)
      .map(parseTicket)
      .filter((ticket): ticket is SupportTicket => ticket !== null),
    next: typeof next === 'string' && ID.test(next) ? next : null,
  }
}
