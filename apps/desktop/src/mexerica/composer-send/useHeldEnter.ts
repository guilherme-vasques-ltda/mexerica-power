import { useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { useStableCallback } from '../../hooks/useStableCallback'

import type { ComposerSendMode } from '../../components/agent/panel/composerMentionChips'

/** Past the next reading of the agents, which is when a computer that connected shows as online. */
const HOLD_MS = 20_000

/**
 * Enter pressed while nothing can be sent, as in the seconds this computer takes to connect after
 * the app opens. The message goes by itself once it can, only if the draft is still the one Enter was
 * pressed on; when that takes too long, the person is told why it did not go.
 */
export function useHeldEnter({
  sendBlocked,
  reason,
  draftKey,
  draft,
  send,
}: {
  sendBlocked: boolean
  reason?: string | null
  draftKey?: string
  /** What would go now: the same value only for the same chat, text and files; null with nothing. */
  draft: () => string | null
  send: (mode?: ComposerSendMode) => void
}) {
  const held = useRef<{ draft: string; mode?: ComposerSendMode } | null>(null)
  const [holding, setHolding] = useState(false)

  /** Ends the wait, whatever it led to, so one Enter never sends twice. */
  const take = () => {
    const was = held.current

    held.current = null
    setHolding(false)

    return was && was.draft === draft() ? was : null
  }
  const release = useStableCallback(() => {
    const was = take()

    if (was) send(was.mode)
  })
  const giveUp = useStableCallback(() => {
    if (take() && reason) toast.info(reason)
  })

  // Another chat took the box: what waited was not asked here.
  useEffect(
    () => () => {
      held.current = null
      setHolding(false)
    },
    [draftKey],
  )
  useEffect(() => {
    if (holding && !sendBlocked) release()
  }, [holding, sendBlocked, release])
  useEffect(() => {
    if (!holding) return
    const timer = setTimeout(giveUp, HOLD_MS)

    return () => clearTimeout(timer)
  }, [holding, giveUp])

  return {
    holding,
    hold(mode?: ComposerSendMode) {
      const now = draft()

      if (now === null) return
      held.current = { draft: now, mode }
      setHolding(true)
    },
    /** The draft changed: what was asked to go is no longer what is there. */
    edited() {
      if (held.current && held.current.draft !== draft()) take()
    },
  }
}
