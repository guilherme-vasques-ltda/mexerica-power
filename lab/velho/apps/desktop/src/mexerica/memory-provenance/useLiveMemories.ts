// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { isNotFound } from '../../api/errors'

import type { AgentMemoryItem, AgentMemoryScope } from '../../api'

export type MemoryEntry = { id: string; scope: AgentMemoryScope }
/** `gone`: removed, or not this person's to read. `failed`: the read may work on another try. */
export type LiveMemory = AgentMemoryItem | 'gone' | 'failed'

/** Reads each listed memory as the server allows it now; the chat's own copy may be out of date. */
export function useLiveMemories(entries: MemoryEntry[], teamId: string | undefined, open: boolean) {
  const [live, setLive] = useState<Partial<Record<string, LiveMemory>>>({})

  useEffect(() => {
    if (!open) return
    let cancelled = false

    for (const { id, scope } of entries) {
      void api
        .agentGetMemory(id, teamId, scope)
        .catch((error: unknown) => (isNotFound(error) ? 'gone' : 'failed'))
        .then((memory) => {
          if (!cancelled) setLive((previous) => ({ ...previous, [id]: memory }))
        })
    }

    return () => {
      cancelled = true
    }
  }, [entries, teamId, open])

  return live
}
