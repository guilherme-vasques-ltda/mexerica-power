// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { sky } from './copy.ts'
import { useClickGuard } from './useClickGuard.ts'

import type { LiveView } from './live-view.ts'

/** Close to the cap, the person says whether this session may spend a step more. */
export function useLiveCap(
  { raise, meter }: LiveView,
  sessionId: string | undefined,
  send: (command: { type: 'raiseCap'; capMicroUsd: number }) => void,
) {
  /** The cap the person chose to keep, in the session they chose it in. */
  const [kept, setKept] = useState<string | null>(null)
  const key = raise && `${sessionId ?? ''}/${String(raise.capMicroUsd)}`

  // The buttons come by themselves: a click meant for what was there before spends nothing.
  const clickCounts = useClickGuard(`${key ?? ''}/${meter ? String(meter.near) : 'paused'}`)

  return {
    question:
      raise && meter?.near && key !== kept
        ? sky('Live pauses at the cap. Allow {more} more for this session?', { more: raise.more })
        : null,
    raise: () => {
      if (raise && clickCounts()) send({ type: 'raiseCap', capMicroUsd: raise.capMicroUsd })
    },
    keep: () => setKept(key),
  }
}
