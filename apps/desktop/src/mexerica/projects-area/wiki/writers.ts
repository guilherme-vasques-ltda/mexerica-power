// The AIs that can write a project's Wiki: the person's own, on their own computers, among the ones
// that answer a question without tools. The ones ready now come first.
import { useRuntimeInstancesQuery } from '../../../lib/query/runtime'

import type { RuntimeInstance } from '../../../types/runtime'

const WRITERS = new Set(['claude-code', 'mexerica-engine'])

const ready = ({ local }: RuntimeInstance) =>
  Number(local?.online !== false && local?.signedIn !== false && !local?.agentUnavailable)

export function useWikiWriters(teamId: string, userId: string): RuntimeInstance[] {
  return (useRuntimeInstancesQuery(teamId).data ?? [])
    .filter(
      (runtime) =>
        runtime.kind === 'local' &&
        runtime.status === 'active' &&
        WRITERS.has(runtime.provider) &&
        runtime.local?.ownerUserId === userId &&
        !runtime.local.shared,
    )
    .toSorted((a, b) => ready(b) - ready(a))
}
