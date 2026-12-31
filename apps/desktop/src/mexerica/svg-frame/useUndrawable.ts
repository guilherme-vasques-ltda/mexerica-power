import { useMemo, useState } from 'react'

import { isHeavyDrawing } from './heavyDrawing'

const KEPT = 50
// A card leaves the screen and comes back; what had to be closed is not tried again.
const closed = new Set<string>()

/** Whether an artifact only has its code to show, and what to call when its preview was closed. */
export function useUndrawable(kind: string, content: string) {
  const heavy = useMemo(() => kind === 'svg' && isHeavyDrawing(content), [kind, content])
  const [, setClosings] = useState(0)

  return {
    undrawable: heavy || closed.has(content),
    onStuck: () => {
      if (closed.size >= KEPT) closed.delete(closed.values().next().value ?? '')
      closed.add(content)
      setClosings((count) => count + 1)
    },
  }
}
