// What the report card and the server agree on (MEP-991). The server announces the card on
// /agent/mexerica-support/capabilities; an old server announces nothing and the app shows nothing.

export const SUPPORT_TICKETS_VERSION = 1
/** From this version the server takes screenshots with a send and returns where a report stands. */
export const SUPPORT_IMAGES_VERSION = 2
/** From this version the server cleans reports with the rules every error report shares. */
export const SUPPORT_REDACTION_VERSION = 3
/** From this version the server takes the person's edited title, description and steps with a send. */
export const SUPPORT_EDIT_VERSION = 4
/** The editable text of a report card, before sending. */
export type SupportEdits = { title: string; description: string; steps: string }
/** At most this many screenshots, and 1 MB for the whole report. */
export const MAX_REPORT_IMAGES = 3
export const REPORT_MAX_BYTES = 1_000_000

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

export const supportImagesReady = (capabilities: SupportCapabilities | undefined) =>
  (capabilities?.supportTickets ?? 0) >= SUPPORT_IMAGES_VERSION

export const supportRedactionReady = (capabilities: SupportCapabilities | undefined) =>
  (capabilities?.supportTickets ?? 0) >= SUPPORT_REDACTION_VERSION

export const supportEditReady = (capabilities: SupportCapabilities | undefined) =>
  (capabilities?.supportTickets ?? 0) >= SUPPORT_EDIT_VERSION

/** The placeholders the server's masking writes in a report's text. */
export const HIDDEN =
  /\[(?:•••|REDACTED:[^\]]+|link with sign-in|e-mail|CPF|CNPJ|card number|IP address|phone|hidden)\]/gu

/** How many placeholders the masking left in a report's text. */
export function hiddenCount(text: string): number {
  return text.match(HIDDEN)?.length ?? 0
}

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

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,6}$/u

/** Where a sent report stands: received, being looked at, or resolved (in a version). */
export type ReportProgress =
  { state: 'received' } | { state: 'in_review' } | { state: 'resolved'; fixedIn?: string }

function parseProgress(value: unknown): ReportProgress | undefined {
  const body = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}

  if (body.state === 'received' || body.state === 'in_review') return { state: body.state }
  if (body.state !== 'resolved') return undefined

  return typeof body.fixedIn === 'string' && VERSION.test(body.fixedIn)
    ? { state: 'resolved', fixedIn: body.fixedIn }
    : { state: 'resolved' }
}

/** Whether the app at `client` (`name/1.2.3`) already has the version with the fix. */
export function hasFix(client: string | null, fixedIn: string): boolean {
  const current = client ? /\/(\d+)\.(\d+)\.(\d+)/u.exec(client) : null
  const target = VERSION.test(fixedIn) ? fixedIn.split('.').map(Number) : null

  if (!current || !target) return false
  for (const [index, part] of current.slice(1, 4).map(Number).entries()) {
    if (part !== target[index]) return part > target[index]!
  }

  return true
}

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
  /** How many screenshots went with it, once sent. */
  images?: number
  progress?: ReportProgress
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
  const images =
    typeof body.images === 'number' &&
    Number.isInteger(body.images) &&
    body.images > 0 &&
    body.images <= MAX_REPORT_IMAGES
      ? body.images
      : undefined
  const progress = status === 'sent' ? parseProgress(body.progress) : undefined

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
    ...(images ? { images } : {}),
    ...(progress ? { progress } : {}),
  }
}

/** Whether these bytes start and end as a JPEG, the one kind of screenshot a report takes. */
export const isJpeg = (bytes: Uint8Array) =>
  bytes.length >= 4 &&
  bytes[0] === 0xff &&
  bytes[1] === 0xd8 &&
  bytes[bytes.length - 2] === 0xff &&
  bytes[bytes.length - 1] === 0xd9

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
