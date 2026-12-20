/** Direct public web search asked by the owner in a Bot's private chat (MEP-1475). */
export const PUBLIC_SEARCH_QUERY_LIMIT = 500
export const PUBLIC_SEARCH_MIN_COST_MICROS = 10_000
export const PUBLIC_SEARCH_MAX_COST_MICROS = 5_000_000
export const PUBLIC_SEARCH_OFFER_MS = 120_000

export type PublicSearchScope = { teamId: string; sessionId: string }
export type PublicSearchRequest = { v: 1; query: string; maxCostMicros: number }
export type PublicSearchOffer = {
  v: 1
  offerId: string
  query: string
  connection: { provider: 'anthropic'; label: string; model: string }
  payer: 'connection_owner'
  currency: 'USD'
  requestedMaxCostMicros: number
  maxCostMicros: number
  reservedCostMicros: number
  actualCostMicros: null
  expiresAt: number
}
/** The offer as the window sees it: `deadline` is the earlier of the server's expiry and 120 s. */
export type PublicSearchHeldOffer = PublicSearchOffer & { deadline: number }
export type PublicSearchAccepted = {
  v: 1
  requestId: string
  status: 'accepted'
  actualCostMicros: null
}
export type PublicSearchFailure = {
  ok: false
  reason:
    | 'unavailable'
    | 'invalid'
    | 'unproven'
    | 'changed'
    | 'expired'
    | 'refused'
    | 'failed'
    | 'unknown'
}
export type PublicSearchPreviewResult =
  { ok: true; offer: PublicSearchHeldOffer } | PublicSearchFailure
export type PublicSearchConfirmResult =
  { ok: true; accepted: PublicSearchAccepted } | PublicSearchFailure

export type PublicSearchWindowApi = {
  mexericaPublicSearchAvailable(scope: PublicSearchScope): Promise<boolean>
  mexericaPublicSearchPreview(
    scope: PublicSearchScope,
    request: PublicSearchRequest,
  ): Promise<PublicSearchPreviewResult>
  mexericaPublicSearchConfirm(
    scope: PublicSearchScope,
    request: PublicSearchRequest,
    offerId: string,
  ): Promise<PublicSearchConfirmResult>
}

type Raw = Record<string, unknown>

const ID = /^[A-Za-z0-9_.:-]{1,200}$/u
const HIDDEN = /[\p{Cc}\p{Cs}\u2028-\u202e\u2066-\u2069]/u
const record = (value: unknown): Raw | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : null
const micros = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const text = (value: unknown, limit = 200): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= limit

export function publicSearchScope(value: unknown): PublicSearchScope | null {
  const raw = record(value)

  return raw &&
    typeof raw.teamId === 'string' &&
    ID.test(raw.teamId) &&
    typeof raw.sessionId === 'string' &&
    ID.test(raw.sessionId)
    ? { teamId: raw.teamId, sessionId: raw.sessionId }
    : null
}

/** The body sent to preview and, unchanged, to confirm; null when it is outside the limits. */
export function publicSearchRequest(
  query: unknown,
  maxCostMicros: unknown,
): PublicSearchRequest | null {
  if (typeof query !== 'string') return null
  const trimmed = query.trim()

  if (!trimmed || trimmed.length > PUBLIC_SEARCH_QUERY_LIMIT || HIDDEN.test(trimmed)) return null
  if (
    !micros(maxCostMicros) ||
    maxCostMicros < PUBLIC_SEARCH_MIN_COST_MICROS ||
    maxCostMicros > PUBLIC_SEARCH_MAX_COST_MICROS
  )
    return null

  return { v: 1, query: trimmed, maxCostMicros }
}

export function sameSearchRequest(a: PublicSearchRequest, b: PublicSearchRequest) {
  return a.query === b.query && a.maxCostMicros === b.maxCostMicros
}

/** Only `{v:1, available:true}` turns the action on; anything else keeps it hidden. */
export function publicSearchAvailable(value: unknown): boolean {
  const raw = record(value)

  return raw?.v === 1 && raw.available === true
}

/**
 * The server's offer, kept only when it proves the limit for exactly this request: the same text
 * and limit, a ceiling no higher than asked, a reserve within the ceiling, no actual cost yet and
 * an expiry still ahead. `receivedAt` is this computer's clock when the answer arrived.
 */
export function publicSearchOffer(
  value: unknown,
  request: PublicSearchRequest,
  receivedAt: number,
): PublicSearchHeldOffer | null {
  const raw = record(value)
  const connection = record(raw?.connection)

  if (!raw || !connection || raw.v !== 1) return null
  if (typeof raw.offerId !== 'string' || !ID.test(raw.offerId)) return null
  if (raw.query !== request.query || raw.requestedMaxCostMicros !== request.maxCostMicros)
    return null
  if (connection.provider !== 'anthropic' || !text(connection.label) || !text(connection.model))
    return null
  if (raw.payer !== 'connection_owner' || raw.currency !== 'USD' || raw.actualCostMicros !== null)
    return null
  const { maxCostMicros, reservedCostMicros, expiresAt } = raw

  if (!micros(maxCostMicros) || maxCostMicros === 0 || maxCostMicros > request.maxCostMicros)
    return null
  if (!micros(reservedCostMicros) || reservedCostMicros > maxCostMicros) return null
  if (!micros(expiresAt)) return null
  const deadline = Math.min(expiresAt, receivedAt + PUBLIC_SEARCH_OFFER_MS)

  if (deadline <= receivedAt) return null

  return {
    v: 1,
    offerId: raw.offerId,
    query: request.query,
    connection: { provider: 'anthropic', label: connection.label, model: connection.model },
    payer: 'connection_owner',
    currency: 'USD',
    requestedMaxCostMicros: request.maxCostMicros,
    maxCostMicros,
    reservedCostMicros,
    actualCostMicros: null,
    expiresAt,
    deadline,
  }
}

/** 202: accepted means started, never finished; the actual cost is still unknown. */
export function publicSearchAccepted(value: unknown): PublicSearchAccepted | null {
  const raw = record(value)

  return raw?.v === 1 &&
    typeof raw.requestId === 'string' &&
    ID.test(raw.requestId) &&
    raw.status === 'accepted' &&
    raw.actualCostMicros === null
    ? { v: 1, requestId: raw.requestId, status: 'accepted', actualCostMicros: null }
    : null
}

/** "0.50" or "0,50" (dollars, up to two decimals) as micros; null outside the accepted range. */
export function usdInputMicros(input: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/u.exec(input.trim())

  if (!match) return null
  const value = Number(match[1]) * 1_000_000 + Number((match.at(2) ?? '').padEnd(2, '0')) * 10_000

  return value >= PUBLIC_SEARCH_MIN_COST_MICROS && value <= PUBLIC_SEARCH_MAX_COST_MICROS
    ? value
    : null
}

/** Micros as dollars, rounded up to the cent (a reserve never reads lower than it is). */
export function microsUpToCent(value: number): number {
  return Math.ceil(value / 10_000) / 100
}

/** Micros as exact dollars, for a ceiling that must not read higher or lower than it is. */
export function microsExact(value: number): number {
  return value / 1_000_000
}
