// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBridgeProvider, linkProviderId } from '../../../shared/mexerica/bot-bridge.ts'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

type Delivery = NonNullable<BridgeLink['conversations'][number]['delivery']>

/** Where the Grok connection of one conversation stands, in the words the person sees. */
export type BridgeState =
  | { kind: 'paused' }
  | { kind: 'expired' }
  | { kind: 'setup' }
  | { kind: 'waiting' }
  | { kind: 'rung'; at: string }
  | { kind: 'missed' }
  | { kind: 'noticed'; at: string }
  | { kind: 'fetched'; at: string }
  | { kind: 'answered'; at: string }
  | { kind: 'checked-in'; at: string | null }
  | { kind: 'seen'; at: string }
  | { kind: 'unknown' }

/** The address Grok calls, on the server this app is signed in to. */
export function connectorUrl(apiUrl: string) {
  let base = apiUrl

  while (base.endsWith('/')) base = base.slice(0, -1)

  return `${base}/mexerica-bot-bridge/mcp`
}

/**
 * The private address of one connection, for apps that add a connector with no sign-in: whoever
 * holds it talks to the Bot in its conversation, so it is only ever copied, never shown.
 */
export function privateConnectorUrl(apiUrl: string, credential: string) {
  return connectorUrl(apiUrl).replace(/\/mcp$/u, `/k/${credential}/mcp`)
}

/** One plain name: "Grok", then "Grok 2", "Grok 3" when the person connects another. */
export function nextBotName(taken: readonly string[], base = 'Grok') {
  const names = new Set(taken.map((name) => name.trim().toLowerCase()))
  const lower = base.toLowerCase()

  if (!names.has(lower)) return base
  let n = 2

  while (names.has(`${lower} ${String(n)}`)) n++

  return `${base} ${String(n)}`
}

export const isDate = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value))

export function conversationCheckIn(link: Pick<BridgeLink, 'conversations'>, channel: string) {
  const at = link.conversations.find((grant) => grant.channel === channel)?.lastCheckInAt

  return at === null || isDate(at) ? at : undefined
}

function readDelivery(value: unknown): Delivery | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { requestId, noticeAcceptedAt, fetchedAt, answeredAt } = value as Record<string, unknown>

  if (typeof requestId !== 'string' || !requestId) return undefined

  return {
    requestId,
    ...(isDate(noticeAcceptedAt) && { noticeAcceptedAt }),
    ...(isDate(fetchedAt) && { fetchedAt }),
    ...(isDate(answeredAt) && { answeredAt }),
  }
}

/**
 * Only bridge providers report progress. A server without `delivery: 1` or without a
 * receipt on this conversation keeps its previous status.
 */
export function withDelivery(links: BridgeLink[], offer: 1 | undefined): BridgeLink[] {
  return links.map((link) => {
    const keep = offer === 1 && isBridgeProvider(linkProviderId(link))

    return {
      ...link,
      conversations: link.conversations.map(({ delivery, ...grant }) => {
        const read = keep ? readDelivery(delivery) : undefined

        return read ? { ...grant, delivery: read } : grant
      }),
    }
  })
}

/** The furthest step a date proves; with no date, nothing past "sent". */
function deliveryState(delivery: Delivery, missed: boolean): BridgeState {
  if (delivery.answeredAt) return { kind: 'answered', at: delivery.answeredAt }
  if (delivery.fetchedAt) return { kind: 'fetched', at: delivery.fetchedAt }
  if (missed) return { kind: 'missed' }
  if (delivery.noticeAcceptedAt) return { kind: 'noticed', at: delivery.noticeAcceptedAt }

  return { kind: 'waiting' }
}

export function bridgeState(link: BridgeLink, channel: string, now: number): BridgeState {
  const grant = link.conversations.find((item) => item.channel === channel)

  if (grant?.paused) return { kind: 'paused' }
  if (link.expiresAt && Date.parse(link.expiresAt) <= now) return { kind: 'expired' }
  const at = conversationCheckIn(link, channel)
  const bell = link.bell?.configured ? link.bell : undefined
  const failed = bell?.failed !== undefined && bell.failed !== bell.test?.status
  const missed = Boolean(grant?.waiting && bell?.on && (bell.state === 'missed' || failed))

  if (at !== undefined) return missed ? { kind: 'missed' } : { kind: 'checked-in', at }
  // An older server says nothing about Grok's visits.
  if (link.seenAt === undefined) return { kind: 'unknown' }
  if (link.seenAt === null) return { kind: 'setup' }
  if (grant?.delivery) return deliveryState(grant.delivery, missed)
  if (missed) return { kind: 'missed' }
  if (grant?.waiting && bell?.state === 'rung' && bell.notifiedAt)
    return { kind: 'rung', at: bell.notifiedAt }
  if (grant?.waiting) return { kind: 'waiting' }

  return { kind: 'seen', at: link.seenAt }
}

/** "2 min ago" in the app's language. */
export function ago(at: string, now: number, language: string) {
  const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto', style: 'short' })
  const seconds = Math.round((Date.parse(at) - now) / 1000)

  if (Math.abs(seconds) < 60) return format.format(0, 'minute')
  const minutes = Math.round(seconds / 60)

  if (Math.abs(minutes) < 60) return format.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)

  if (Math.abs(hours) < 24) return format.format(hours, 'hour')

  return format.format(Math.round(hours / 24), 'day')
}
