import {
  publicSearchAccepted,
  publicSearchAvailable,
  publicSearchOffer,
  publicSearchRequest,
  publicSearchScope,
  sameSearchRequest,
} from '../../../../shared/mexerica/public-search.ts'

import type {
  PublicSearchConfirmResult,
  PublicSearchFailure,
  PublicSearchPreviewResult,
  PublicSearchRequest,
  PublicSearchScope,
} from '../../../../shared/mexerica/public-search.ts'

type Call = (method: 'GET' | 'POST', route: string, body?: unknown) => Promise<unknown>
type Held = {
  account: string
  sender: number
  scope: PublicSearchScope
  request: PublicSearchRequest
  deadline: number
}
export type PublicSearchDeps = {
  call: Call
  /** Who is signed in, so an offer never crosses accounts or servers. */
  account: () => Promise<string>
  now?: () => number
}

const HELD_LIMIT = 16
const fail = (reason: PublicSearchFailure['reason']): PublicSearchFailure => ({ ok: false, reason })

const route = ({ teamId, sessionId }: PublicSearchScope, rest = '') =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/public-search${rest}?teamId=${encodeURIComponent(teamId)}`

/** The scope and the exact body the window asks for; null when either is malformed. */
function asked(rawScope: unknown, rawRequest: unknown) {
  const scope = publicSearchScope(rawScope)
  const raw = rawRequest as Partial<PublicSearchRequest> | null
  const request = publicSearchRequest(raw?.query, raw?.maxCostMicros)

  return scope && request && raw?.v === 1 && raw.query === request.query ? { scope, request } : null
}

const sameOffer = (
  offer: Held,
  sender: number,
  scope: PublicSearchScope,
  request: PublicSearchRequest,
) =>
  offer.sender === sender &&
  scope.teamId === offer.scope.teamId &&
  scope.sessionId === offer.scope.sessionId &&
  sameSearchRequest(request, offer.request)

const status = (error: unknown) =>
  error && typeof error === 'object' && typeof (error as { status?: unknown }).status === 'number'
    ? (error as { status: number }).status
    : undefined

function previewFailure(error: unknown): PublicSearchFailure {
  const code = status(error)

  if (code === 404) return fail('unavailable')
  if (code === 400 || code === 422) return fail('invalid')
  if (code === 402 || code === 403 || code === 409 || code === 429) return fail('refused')

  return fail('failed')
}

/** A confirm only counts as not sent when the server answered with a refusal. */
function confirmFailure(error: unknown): PublicSearchFailure {
  const code = status(error)

  if (code === 404) return fail('unavailable')
  if (code === 410) return fail('expired')
  if (code === 400 || code === 422) return fail('invalid')
  if (code === 402 || code === 403 || code === 409 || code === 429) return fail('refused')

  return fail('unknown')
}

/**
 * Preview and confirm of the public search. Main keeps each proven offer, so a confirm goes out
 * once, only for the same window, account, chat and exact body, and only before it expires.
 */
export function createPublicSearch({ call, account, now = Date.now }: PublicSearchDeps) {
  const held = new Map<string, Held>()

  function prune() {
    const at = now()

    for (const [id, offer] of held) if (offer.deadline <= at) held.delete(id)
  }

  async function available(rawScope: unknown): Promise<boolean> {
    const scope = publicSearchScope(rawScope)

    if (!scope) return false
    try {
      return publicSearchAvailable(await call('GET', route(scope)))
    } catch {
      return false
    }
  }

  async function preview(
    sender: number,
    rawScope: unknown,
    rawRequest: unknown,
  ): Promise<PublicSearchPreviewResult> {
    const wanted = asked(rawScope, rawRequest)

    if (!wanted) return fail('invalid')
    const { scope, request } = wanted
    let who: string
    let answer: unknown

    try {
      who = await account()
      answer = await call('POST', route(scope, '/preview'), request)
    } catch (error) {
      return previewFailure(error)
    }
    const offer = publicSearchOffer(answer, request, now())

    if (!offer) return fail('unproven')
    prune()
    while (held.size >= HELD_LIMIT) held.delete(held.keys().next().value!)
    held.set(offer.offerId, { account: who, sender, scope, request, deadline: offer.deadline })

    return { ok: true, offer }
  }

  async function confirm(
    sender: number,
    rawScope: unknown,
    rawRequest: unknown,
    offerId: unknown,
  ): Promise<PublicSearchConfirmResult> {
    if (typeof offerId !== 'string') return fail('invalid')
    const offer = held.get(offerId)

    held.delete(offerId)
    if (!offer || offer.deadline <= now()) return fail('expired')
    const wanted = asked(rawScope, rawRequest)

    if (!wanted || !sameOffer(offer, sender, wanted.scope, wanted.request)) return fail('changed')
    let who: string
    let answer: unknown

    try {
      who = await account()
    } catch {
      return fail('failed')
    }
    if (who !== offer.account) return fail('changed')
    if (offer.deadline <= now()) return fail('expired')
    try {
      answer = await call('POST', route(offer.scope, '/confirm'), { ...offer.request, offerId })
    } catch (error) {
      return confirmFailure(error)
    }
    const accepted = publicSearchAccepted(answer)

    return accepted ? { ok: true, accepted } : fail('unknown')
  }

  /** A window that goes away takes its offers with it. */
  function forget(sender: number) {
    for (const [id, offer] of held) if (offer.sender === sender) held.delete(id)
  }

  return { available, preview, confirm, forget }
}
