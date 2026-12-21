import { useCallback, useRef, useState } from 'react'

import { sameSearchRequest } from '../../../shared/mexerica/public-search'

import type {
  PublicSearchAccepted,
  PublicSearchFailure,
  PublicSearchHeldOffer,
  PublicSearchRequest,
  PublicSearchScope,
} from '../../../shared/mexerica/public-search'

export type PublicSearchPhase =
  | { kind: 'form'; failure?: PublicSearchFailure['reason'] }
  | { kind: 'preparing'; request: PublicSearchRequest }
  | {
      kind: 'review'
      request: PublicSearchRequest
      offer: PublicSearchHeldOffer
      failure?: PublicSearchFailure['reason']
    }
  | { kind: 'confirming'; request: PublicSearchRequest; offer: PublicSearchHeldOffer }
  | { kind: 'accepted'; accepted: PublicSearchAccepted }
  | { kind: 'unknown' }

const matches = (request: PublicSearchRequest, offer: PublicSearchHeldOffer) =>
  sameSearchRequest(request, {
    v: 1,
    query: offer.query,
    maxCostMicros: offer.requestedMaxCostMicros,
  })

/**
 * Preview, then one confirm of exactly what was reviewed. A late answer after Back or a new
 * preview is dropped; a confirm whose answer is lost is never repeated.
 */
export function usePublicSearchFlow(scope: PublicSearchScope, now: () => number = Date.now) {
  const [phase, setPhase] = useState<PublicSearchPhase>({ kind: 'form' })
  const turn = useRef(0)

  const preview = useCallback(
    async (request: PublicSearchRequest) => {
      const mine = ++turn.current

      setPhase({ kind: 'preparing', request })
      let result: Awaited<ReturnType<typeof window.api.mexericaPublicSearchPreview>>

      try {
        result = await window.api.mexericaPublicSearchPreview(scope, request)
      } catch {
        result = { ok: false, reason: 'failed' }
      }
      if (mine !== turn.current) return
      setPhase(
        result.ok && matches(request, result.offer)
          ? { kind: 'review', request, offer: result.offer }
          : { kind: 'form', failure: result.ok ? 'unproven' : result.reason },
      )
    },
    [scope],
  )

  const confirm = useCallback(async () => {
    if (phase.kind !== 'review') return
    const { request, offer } = phase

    if (!matches(request, offer)) {
      setPhase({ kind: 'form', failure: 'changed' })

      return
    }
    if (offer.deadline <= now()) {
      setPhase({ ...phase, failure: 'expired' })

      return
    }
    const mine = ++turn.current

    setPhase({ kind: 'confirming', request, offer })
    let result: Awaited<ReturnType<typeof window.api.mexericaPublicSearchConfirm>>

    try {
      result = await window.api.mexericaPublicSearchConfirm(scope, request, offer.offerId)
    } catch {
      result = { ok: false, reason: 'unknown' }
    }
    if (mine !== turn.current) return
    if (result.ok) setPhase({ kind: 'accepted', accepted: result.accepted })
    else if (result.reason === 'unknown') setPhase({ kind: 'unknown' })
    else setPhase({ kind: 'form', failure: result.reason })
  }, [now, phase, scope])

  const back = useCallback(() => {
    turn.current++
    setPhase({ kind: 'form' })
  }, [])

  return { phase, preview, confirm, back }
}
