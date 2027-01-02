import { useEffect } from 'react'

import type { Tallies } from './searchFilter'

/** Tells the chips how many Bots, tasks, messages and questions were found, once all answered. */
export function useSearchTally({
  ready,
  bots,
  tasks,
  hasMore,
  inbox,
  messages,
  onTally,
}: {
  ready: boolean
  bots: number
  tasks: number
  hasMore: boolean
  inbox: number
  messages: { hits: readonly unknown[]; hasMore: boolean; loading: boolean }
  onTally?: (tallies: Tallies) => void
}) {
  const tallied = ready && !messages.loading
  const found = messages.hits.length
  const { hasMore: moreMessages } = messages

  useEffect(() => {
    if (!tallied) return
    onTally?.({
      bots: { count: bots, more: hasMore },
      tasks: { count: tasks, more: hasMore },
      inbox: { count: inbox, more: false },
      messages: { count: found, more: moreMessages },
    })
  }, [tallied, onTally, bots, tasks, hasMore, inbox, found, moreMessages])
}
