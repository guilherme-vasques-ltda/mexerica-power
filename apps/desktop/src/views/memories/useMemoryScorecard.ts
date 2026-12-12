import { useEffect, useMemo, useState } from 'react'

import { api } from '../../api'

import type { AgentMemoryItem, AgentMemoryScore } from '../../api'

// Per-memory retention for the Used / Last used columns and the detail pane.
// Best-effort decoration — a failed fetch leaves the plain table.
export function useMemoryScorecard(teamId: string, rows: AgentMemoryItem[]) {
  const [scores, setScores] = useState<Record<string, AgentMemoryScore>>({})
  const rowIdsKey = useMemo(() => rows.map((r) => r.id).join(','), [rows])

  useEffect(() => {
    if (!rowIdsKey) return
    let cancelled = false

    void api
      .agentGetMemoryScorecard(teamId, rowIdsKey.split(','))
      .then((res) => {
        if (cancelled) return
        setScores((prev) => ({ ...prev, ...res.scores }))
      })
      .catch(() => {
        // Scores are optional. Keep the table usable without them.
      })

    return () => {
      cancelled = true
    }
  }, [teamId, rowIdsKey])

  return { scores }
}
