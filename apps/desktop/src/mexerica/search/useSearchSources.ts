import { useCallback, useMemo, useState } from 'react'

import { useSourceSearch } from './sources/useSourceSearch'

import type { Tallies } from './searchFilter'

/** The sources of the search on screen, and how many results of every kind its chips show. */
export function useSearchSources(search: {
  teamId: string
  userId: string
  query: string
  enabled: boolean
}) {
  const { query } = search
  const sources = useSourceSearch(search)
  const [counted, setCounted] = useState<{ query: string; tallies: Tallies }>()
  const setTally = useCallback((tallies: Tallies) => setCounted({ query, tallies }), [query])
  const tallies = useMemo(
    (): Tallies => ({
      ...(counted && query && counted.query === query ? counted.tallies : {}),
      ...Object.fromEntries(
        sources.groups.map(({ key, found }) => [key, { count: found.count, more: found.more }]),
      ),
    }),
    [counted, query, sources.groups],
  )

  return { sources, tallies, setTally }
}
