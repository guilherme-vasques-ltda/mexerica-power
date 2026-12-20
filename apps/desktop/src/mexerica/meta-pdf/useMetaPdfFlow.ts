import { useCallback, useEffect, useRef, useState } from 'react'

import {
  afterDispatch,
  answerOf,
  anything,
  isAvailability,
  isConnectionView,
  isResult,
  offerFor,
} from './api'

import type {
  MetaPdfConnectionView,
  MetaPdfOffer,
  MetaPdfResult,
} from '../../../shared/mexerica/meta-pdf'
import type { MetaPdfAvailability, MetaPdfShownIssue, MetaPdfWindowApi } from './api'

export type MetaPdfPhase =
  | { kind: 'loading' }
  | { kind: 'account'; issue?: MetaPdfShownIssue; busy?: 'connect' | 'test' | 'revoke' }
  | { kind: 'ask'; issue?: MetaPdfShownIssue; preparing?: boolean }
  | { kind: 'review'; offer: MetaPdfOffer; issue?: MetaPdfShownIssue }
  | { kind: 'running'; offer: MetaPdfOffer }
  | { kind: 'result'; offer: MetaPdfOffer; result: MetaPdfResult }
  | { kind: 'stopped'; issue: MetaPdfShownIssue }

const call = async <T>(work: () => Promise<T>, fallback: T) => {
  try {
    return await work()
  } catch {
    return fallback
  }
}

/**
 * Connection, proof, review and one run of exactly what was reviewed. A late answer after Back,
 * a new step or closing is dropped; a test or run whose answer is lost is never repeated
 * and never reported as not sent.
 */
export function useMetaPdfFlow(
  teamId: string,
  api: MetaPdfWindowApi,
  now: () => number = Date.now,
) {
  const [connection, setConnection] = useState<MetaPdfConnectionView>()
  const [access, setAccess] = useState<MetaPdfAvailability | null>(null)
  const [phase, setPhase] = useState<MetaPdfPhase>({ kind: 'loading' })
  const turn = useRef(0)
  const held = useRef<string | undefined>(undefined)

  const drop = useCallback(() => {
    const approvalId = held.current

    held.current = undefined
    if (approvalId) void call(() => api.discard({ teamId, approvalId }), null)
  }, [api, teamId])

  const refresh = useCallback(
    async (issue?: MetaPdfShownIssue) => {
      const mine = ++turn.current
      const raw = await call(() => api.connection(teamId), { status: 'unavailable' } as const)
      const view: MetaPdfConnectionView = isConnectionView(raw) ? raw : { status: 'unavailable' }
      const proof =
        view.status === 'configured' ? await call(() => api.available(teamId), null) : null
      const proven = isAvailability(proof) && proof.expiresAt > now() ? proof : null

      if (mine !== turn.current) return
      setConnection(view)
      setAccess(proven)
      setPhase(proven ? { kind: 'ask', issue } : { kind: 'account', issue })
    },
    [api, now, teamId],
  )

  useEffect(() => {
    const counter = turn

    void refresh()

    return () => {
      counter.current++
      drop()
    }
  }, [drop, refresh])

  const connect = useCallback(
    async (key: string, payerLabel: string) => {
      const mine = ++turn.current

      setPhase({ kind: 'account', busy: 'connect' })
      const result = answerOf(
        await call(() => api.connect({ teamId, key, payerLabel }), null),
        isConnectionView,
      )

      if (mine !== turn.current) return
      await refresh(result.ok ? undefined : result.issue)
    },
    [api, refresh, teamId],
  )

  const test = useCallback(async () => {
    const mine = ++turn.current

    setPhase({ kind: 'account', busy: 'test' })
    const result = answerOf(await call(() => api.test(teamId), null), isAvailability)

    if (mine !== turn.current) return
    await refresh(result.ok ? undefined : afterDispatch(result.issue))
  }, [api, refresh, teamId])

  const revoke = useCallback(async () => {
    if (connection?.status !== 'configured') return
    drop()
    const mine = ++turn.current

    setPhase({ kind: 'account', busy: 'revoke' })
    const result = answerOf(
      await call(() => api.revoke({ teamId, revision: connection.revision }), null),
      anything,
    )

    if (mine !== turn.current) return
    await refresh(result.ok ? undefined : result.issue)
  }, [api, connection, drop, refresh, teamId])

  const preview = useCallback(
    async (question: string) => {
      drop()
      const mine = ++turn.current

      setPhase({ kind: 'ask', preparing: true })
      const result = answerOf(
        await call(() => api.preview({ teamId, question }), null),
        offerFor(question),
      )

      if (mine !== turn.current) {
        if (result.ok)
          void call(() => api.discard({ teamId, approvalId: result.value.approvalId }), null)

        return
      }
      if (result.ok) {
        held.current = result.value.approvalId
        setPhase({ kind: 'review', offer: result.value })
      } else setPhase({ kind: 'ask', issue: result.issue })
    },
    [api, drop, teamId],
  )

  const run = useCallback(async () => {
    if (phase.kind !== 'review') return
    const { offer } = phase

    if (offer.expiresAt <= now() || held.current !== offer.approvalId) {
      drop()
      setPhase({ ...phase, issue: 'consent_required' })

      return
    }
    held.current = undefined
    const mine = ++turn.current

    setPhase({ kind: 'running', offer })
    const result = answerOf(
      await call(() => api.run({ teamId, approvalId: offer.approvalId }), null),
      isResult,
    )

    if (mine !== turn.current) return
    if (result.ok) setPhase({ kind: 'result', offer, result: result.value })
    else if (afterDispatch(result.issue) === 'consent_required')
      setPhase({ kind: 'review', offer, issue: 'consent_required' })
    else setPhase({ kind: 'stopped', issue: 'delivery_unknown' })
  }, [api, drop, now, phase, teamId])

  const back = useCallback(() => {
    drop()
    turn.current++
    setPhase(access ? { kind: 'ask' } : { kind: 'account' })
  }, [access, drop])

  const manage = useCallback(() => {
    drop()
    turn.current++
    setPhase({ kind: 'account' })
  }, [drop])

  return { phase, connection, access, connect, test, revoke, preview, run, back, manage }
}
