// Every sub-issue already read under an issue, level by level. It asks the server for nothing.
import { notifyManager } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

import { queryClient } from '../../../lib/query/client'
import { childrenQuery } from '../queries'

import type { Issue } from '../../../../shared/mexerica/project-issues/model'
import type { Where } from '../queries'

function loadedBelow(at: Where, issueId: string, seen = new Set([issueId])): Issue[] {
  const data = queryClient.getQueryData(childrenQuery(at, issueId).queryKey)

  return (data?.pages.flatMap((page) => page.issues) ?? []).flatMap((issue) => {
    if (seen.has(issue.id)) return []
    seen.add(issue.id)

    return [issue, ...loadedBelow(at, issue.id, seen)]
  })
}

// Told after the render: a level that starts reading adds its query while it is drawn.
const subscribe = (changed: () => void) =>
  queryClient.getQueryCache().subscribe(notifyManager.batchCalls(changed))

export function useLoadedBelow(at: Where, issueId: string) {
  useSyncExternalStore(subscribe, () =>
    loadedBelow(at, issueId)
      .map((issue) => issue.id)
      .join(),
  )

  return loadedBelow(at, issueId)
}
