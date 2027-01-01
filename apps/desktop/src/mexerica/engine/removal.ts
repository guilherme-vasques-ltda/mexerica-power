// What the app changes while the server retires Mexerica Engine. An older server announces
// nothing, and every answer here is then the one from before.
import { usable } from '../../lib/agentName.ts'

import type { RuntimeInstance } from '../../types/runtime.ts'

/** OpenCode starts a new chat unasked only when nothing else on its own computer can. */
export function withoutStandIn<T extends RuntimeInstance>(rows: T[], saved: string | undefined) {
  const others = rows.filter((row) => row.provider !== 'opencode' && usable(row))

  return rows.filter(
    (row) =>
      row.provider !== 'opencode' ||
      row.id === saved ||
      !others.some(
        ({ local }) =>
          local?.ownerUserId === row.local?.ownerUserId && local?.deviceId === row.local?.deviceId,
      ),
  )
}
