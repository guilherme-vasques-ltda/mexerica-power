import { useEffect, useRef, useState } from 'react'

import { useStableCallback } from '../../hooks/useStableCallback'

import type { Availability } from '../../../electron/main/mexerica/skyberga/host-wire.ts'

export type OpenRefusal = Exclude<Availability, 'ready'>

export const OPEN_NOTICE_RECHECK_MS = 10_000

/**
 * Why Skyberga did not open, kept true while it shows: it follows the cause as it changes and
 * goes away once nothing is in the way. Checking only reads; it never opens or sends anything.
 */
export function useOpenNotice(check: () => Promise<Availability>) {
  const [reason, setReason] = useState<OpenRefusal | null>(null)
  const latest = useRef(0)

  const show = (next: OpenRefusal | null) => {
    latest.current++
    setReason(next)
  }
  const read = async (whenReady: OpenRefusal | null) => {
    const mine = ++latest.current
    const next = await check()

    if (mine === latest.current) setReason(next === 'ready' ? whenReady : next)
  }
  const recheck = useStableCallback(() => void read(null))
  const showing = reason !== null

  useEffect(() => {
    if (!showing) return
    const timer = setInterval(() => {
      if (!document.hidden) recheck()
    }, OPEN_NOTICE_RECHECK_MS)
    const offRuntime = window.api.onLocalRuntimeState(recheck)

    window.addEventListener('online', recheck)
    window.addEventListener('focus', recheck)

    return () => {
      clearInterval(timer)
      offRuntime()
      window.removeEventListener('online', recheck)
      window.removeEventListener('focus', recheck)
    }
  }, [showing, recheck])

  return {
    reason,
    show,
    recheck,
    /** After a start that failed: with nothing in the way any more, it still did not open. */
    explain: () => read('failed'),
  }
}
