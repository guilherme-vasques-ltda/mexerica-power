import { useMemo, useSyncExternalStore } from 'react'

import { isHeavyDrawing } from './heavyDrawing'

const KEPT = 50
// A card leaves the screen and comes back; what had to be closed is not tried again.
const closed = new Set<string>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

function close(content: string) {
  if (closed.size >= KEPT) closed.delete(closed.values().next().value ?? '')
  closed.add(content)
  for (const listener of listeners) listener()
}

/** Whether an artifact only has its code to show, and what to call when its preview was closed. */
export function useUndrawable(kind: string, content: string) {
  const heavy = useMemo(() => kind === 'svg' && isHeavyDrawing(content), [kind, content])
  const stopped = useSyncExternalStore(subscribe, () => closed.has(content))

  return { undrawable: heavy || stopped, onStuck: () => close(content) }
}
