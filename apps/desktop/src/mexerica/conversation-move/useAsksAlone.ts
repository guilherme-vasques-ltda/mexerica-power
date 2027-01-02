// Mexerica (MEP-3188): the chat, the Agent's details and Edit Agent each show a picker of the same
// conversation, and a question about it must be asked once.
import { useLayoutEffect, useState, useSyncExternalStore } from 'react'

const pickers = new Map<string, object[]>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

function update(id: string, next: object[]) {
  if (next.length) pickers.set(id, next)
  else pickers.delete(id)
  for (const listener of listeners) listener()
}

/** True for the one picker that draws question `id`: the first still mounted. */
export function useAsksAlone(id: string | undefined): boolean {
  const [me] = useState(() => ({}))

  useLayoutEffect(() => {
    if (!id) return
    update(id, [...(pickers.get(id) ?? []), me])

    return () => {
      update(
        id,
        (pickers.get(id) ?? []).filter((picker) => picker !== me),
      )
    }
  }, [id, me])

  return useSyncExternalStore(subscribe, () => Boolean(id) && pickers.get(id!)?.[0] === me)
}
