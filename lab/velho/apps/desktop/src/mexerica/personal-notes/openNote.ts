import { useEffect, useSyncExternalStore } from 'react'

// The note another part of the app asks Notes to open, by team, until Notes takes it.
const asked = new Map<string, string>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function askNote(teamId: string, id: string) {
  asked.set(teamId, id)
  for (const listener of listeners) listener()
}

/** Opens each note asked for once, whether Notes was already on screen or not. */
export function useAskedNote(teamId: string, open: (id: string) => void) {
  const id = useSyncExternalStore(subscribe, () => asked.get(teamId))

  useEffect(() => {
    if (!id || !asked.delete(teamId)) return
    for (const listener of listeners) listener()
    open(id)
  }, [id, open, teamId])
}
