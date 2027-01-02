import { useEffect, useMemo, useState } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { windowApi } from '../responses-attachments/contract.ts'

export function useLocalVideos(
  team: string | undefined,
  conversation: string,
  revision: boolean | string | undefined,
  viewer?: string,
) {
  const owner = useCurrentUser()?.id
  const account = viewer ?? owner
  const scope = useMemo(
    () => (team && account ? { team, conversation, owner: account } : null),
    [team, conversation, account],
  )
  const key = JSON.stringify(scope)
  const [snapshot, setSnapshot] = useState<{ key: string; ids: Set<string> }>()

  useEffect(() => {
    let current = true

    if (scope)
      void windowApi()
        ?.mexericaListLocalVideos?.(scope)
        .catch(() => null)
        .then((ids) => {
          if (!current || !Array.isArray(ids)) return
          setSnapshot({
            key,
            ids: new Set(ids.filter((id): id is string => typeof id === 'string')),
          })
        })

    return () => {
      current = false
    }
  }, [key, scope, revision])

  return { scope, ids: snapshot?.key === key ? snapshot.ids : undefined }
}
