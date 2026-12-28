// What the card and Management read of a report. The card shows its person exactly what leaves;
// Management shows the admins the ticket, by the person's internal id only.
import { maskReport } from './mask'

import type { SupportReport } from './store'

export const PLATFORMS = ['macos', 'windows', 'linux', 'ios', 'android', 'cli'] as const

/** The app's own name and version, as `name/1.2.3`; anything else a client sent is not kept. */
const CLIENT = /^[a-z][a-z0-9-]{0,39}\/\d{1,4}\.\d{1,4}\.\d{1,6}(?:[-+][a-z0-9.]{1,20})?$/i

/** The client header as a report keeps it, under the product's own name. */
export function reportClient(value: string | undefined): string | undefined {
  return value && CLIENT.test(value) ? value.replace(/^nuphos-/i, 'mexerica-') : undefined
}

/** An app version the team names as the one with the fix. */
export const FIXED_IN = /^\d{1,4}\.\d{1,4}\.\d{1,6}$/u

/** Where a sent report stands, as its person follows it in the card. */
function progress(report: SupportReport) {
  if (report.status === 'in_review') return { state: 'in_review' as const }
  if (report.status === 'resolved')
    return { state: 'resolved' as const, ...(report.fixedIn ? { fixedIn: report.fixedIn } : {}) }

  return { state: 'received' as const }
}

/** The engine's id as the card and the issue name it, never the origin's. */
export const reportRuntime = (value: string | undefined) =>
  value ? value.replace(/nuphos/gi, 'mexerica').slice(0, 60) : undefined

function cardStatus(report: SupportReport, now: Date) {
  if (report.status === 'proposed') return report.expiresAt <= now ? 'expired' : 'proposed'
  if (report.status === 'dismissed' || report.status === 'expired') return report.status

  return 'sent'
}

/** The card's view: what goes out, and whether it went. */
export function cardView(stored: SupportReport, now: Date) {
  const report = maskReport(stored)

  return {
    id: report._id.toHexString(),
    sessionId: report.sessionId,
    kind: report.kind,
    title: report.title,
    description: report.description,
    ...(report.steps ? { steps: report.steps } : {}),
    ...(report.runtime ? { runtime: report.runtime } : {}),
    status: cardStatus(report, now),
    expiresAt: report.expiresAt.toISOString(),
    ...(report.sentAt ? { sentAt: report.sentAt.toISOString() } : {}),
    ...(report.images ? { images: report.images } : {}),
    ...(cardStatus(report, now) === 'sent' ? { progress: progress(report) } : {}),
  }
}

/** Management's view of a sent ticket. */
export function ticketView(stored: SupportReport) {
  const report = maskReport(stored)
  const target = report.moderationTarget
  const steps = !target
    ? report.steps
    : target.kind === 'page'
      ? target.url
      : target.kind === 'member'
        ? `Member: ${target.memberId} · Team: ${report.teamId}`
        : `Conversation: ${target.conversationId} · Message: ${target.messageId} · Team: ${report.teamId}`

  return {
    id: report._id.toHexString(),
    kind: report.kind,
    origin: report.origin,
    title: report.title,
    description: report.description,
    ...(steps ? { steps } : {}),
    ...(report.runtime ? { runtime: report.runtime } : {}),
    ...(report.client ? { client: report.client } : {}),
    ...(report.platform ? { platform: report.platform } : {}),
    status: report.status,
    ...(report.fixedIn ? { fixedIn: report.fixedIn } : {}),
    ...(report.images ? { images: report.images } : {}),
    userId: report.userId,
    sentAt: (report.sentAt ?? report.createdAt).toISOString(),
    ...(report.issue?.state === 'created'
      ? { issue: { identifier: report.issue.identifier, url: report.issue.url } }
      : {}),
    ...(report.statusChangedAt ? { statusChangedAt: report.statusChangedAt.toISOString() } : {}),
  }
}
