// The way through issues: the list stays underneath, and going back lands where the person was.
import { useEffect, useRef, useState } from 'react'

import type { Spot } from './usePlace'
import type { RefObject } from 'react'

export function useTrail(
  list: RefObject<HTMLElement | null>,
  issueId: string | null,
  onIssueChange: (issueId: string | null) => void,
) {
  const [trail, setTrail] = useState<{ id: string; identifier: string }[]>([])
  const [spots] = useState(() => new Map<string, Spot>())
  const from = useRef<string | null>(null)

  useEffect(() => {
    if (issueId) return
    const row = from.current

    from.current = null
    if (row)
      list.current
        ?.querySelector<HTMLElement>(`[data-open="${row}"]`)
        ?.focus({ preventScroll: true })
  }, [issueId, list])

  return {
    spots,
    backTo: trail.at(-1)?.identifier,
    /** From the list. */
    enter: (id: string) => {
      from.current = id
      setTrail([])
      spots.clear()
      onIssueChange(id)
    },
    open: (current: { id: string; identifier: string }, id: string, spot: Spot) => {
      spots.set(current.id, spot)
      setTrail([...trail, current])
      onIssueChange(id)
    },
    back: () => {
      setTrail(trail.slice(0, -1))
      onIssueChange(trail.at(-1)?.id ?? null)
    },
  }
}
