import { useCallback, useMemo } from 'react'

import { trackOpened } from '../../../components/session-search/searchResultMeta'
import { listedSources, noticedSources } from '../searchFilter'

import type { SearchFilter } from '../searchFilter'
import type { SourceItem, SourceSearch, SourceTarget } from './types'

/** The sources' rows under the filter chosen, and what is still to say about them. */
export function useSourceList(
  sources: SourceSearch,
  filter: SearchFilter,
  query: string,
  onOpen?: (target: SourceTarget) => void,
) {
  const groups = useMemo(() => listedSources(sources.groups, filter), [sources.groups, filter])
  const items = useMemo(() => groups.flatMap(({ found }) => found.items), [groups])
  const noticed = noticedSources(sources, filter)
  const open = useCallback(
    (item: SourceItem, at: number, method: 'mouse' | 'keyboard') => {
      trackOpened(item.target.kind, at, method, query)
      onOpen?.(item.target)
    },
    [onOpen, query],
  )

  return {
    groups,
    items,
    noticed,
    open,
    waiting: noticed.pending.length > 0,
    /** Something was not searched, so an empty list is not "nothing found". */
    incomplete:
      noticed.failed.length > 0 || noticed.groups.some(({ found }) => found.unseen.length > 0),
  }
}
