// What the report card and the server agree on (MEP-991). The server announces the card on
// /agent/mexerica-support/capabilities; an old server announces nothing and the app shows nothing.

export const SUPPORT_TICKETS_VERSION = 1

export type SupportCapabilities = { supportTickets: number }

export const NO_SUPPORT: SupportCapabilities = { supportTickets: 0 }

export function parseSupportCapabilities(value: unknown): SupportCapabilities {
  const version = (value as { supportTickets?: unknown } | null)?.supportTickets

  return typeof version === 'number' && Number.isInteger(version) && version > 0
    ? { supportTickets: version }
    : NO_SUPPORT
}

export const supportReady = (capabilities: SupportCapabilities | undefined) =>
  (capabilities?.supportTickets ?? 0) >= SUPPORT_TICKETS_VERSION

/** The card the server draws in the chat, under this tool name. */
export const SUPPORT_CARD_TOOL = 'mexerica_support_report'

const ID = /^[0-9a-f]{24}$/u

/** The report a card part names, or null when the part is not one this app knows. */
export function supportCardReportId(input: unknown): string | null {
  const card = (input as { mexericaSupportReport?: unknown } | null)?.mexericaSupportReport

  if (!card || typeof card !== 'object' || Array.isArray(card)) return null
  const { reportId, ...rest } = card as { reportId?: unknown }

  return Object.keys(rest).length === 0 && typeof reportId === 'string' && ID.test(reportId)
    ? reportId
    : null
}

export const isSupportReportCardPart = (part: { toolName: string; input?: unknown }) =>
  part.toolName === SUPPORT_CARD_TOOL && supportCardReportId(part.input) !== null

export const REPORT_STATUSES = ['proposed', 'sent', 'dismissed', 'expired'] as const
export type ReportStatus = (typeof REPORT_STATUSES)[number]

/** A report as the card shows it: every value written by the server, masked before it was kept. */
export type SupportReport = {
  id: string
  sessionId: string
  kind: 'bug' | 'feature'
  title: string
  description: string
  steps?: string
  runtime?: string
  status: ReportStatus
  expiresAt: string
}

const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.length <= max ? value : null

export function parseSupportReport(value: unknown): SupportReport {
  const body = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const id = text(body.id, 24)
  const sessionId = text(body.sessionId, 200)
  const title = text(body.title, 200)
  const description = text(body.description, 20_000)
  const expiresAt = text(body.expiresAt, 40)
  const status = REPORT_STATUSES.find((entry) => entry === body.status)
  const kind = (['bug', 'feature'] as const).find((entry) => entry === body.kind)

  if (
    !id ||
    !ID.test(id) ||
    !sessionId ||
    !title ||
    !description ||
    !expiresAt ||
    !status ||
    !kind ||
    Number.isNaN(Date.parse(expiresAt))
  )
    throw new Error('Invalid report')
  const steps = text(body.steps, 10_000)
  const runtime = text(body.runtime, 60)

  return {
    id,
    sessionId,
    kind,
    title,
    description,
    ...(steps ? { steps } : {}),
    ...(runtime ? { runtime } : {}),
    status,
    expiresAt,
  }
}

/** The facts the app adds when the person sends, shown in the card before they do. */
export type SupportFacts = { client: string | null; platform: 'macos' | 'windows' | 'linux' }

/** `mexerica-desktop/0.172.0` as people read it: Mexerica Desktop 0.172.0. */
export function appName(client: string | null): string | null {
  const [, id, version] = (client ? /^([a-z][a-z0-9-]*)\/(.+)$/iu.exec(client) : null) ?? []

  if (!id || !version) return null
  const name = id
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')

  return `${name} ${version}`
}
