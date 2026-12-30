import { useSyncExternalStore } from 'react'

type Origin = { sessionId: string; agentId: string; name: string }

const listeners = new Set<() => void>()
const origins = new Map<string, Origin>()
const keyOf = (teamId: string, userId: string, agentId: string) =>
  JSON.stringify([teamId, userId, agentId])

/** The conversation a person came from, kept with the Agent they continued with. */
export function rememberOrigin(teamId: string, userId: string, agentId: string, origin?: Origin) {
  const key = keyOf(teamId, userId, agentId)

  origins.delete(key)
  if (origin) origins.set(key, origin)
  for (const listener of listeners) listener()
}

export function useOrigin(teamId: string, userId: string, agentId: string) {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    () => origins.get(keyOf(teamId, userId, agentId)),
    () => undefined,
  )
}
