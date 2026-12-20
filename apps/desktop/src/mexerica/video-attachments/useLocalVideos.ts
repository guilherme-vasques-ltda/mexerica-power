import { useEffect, useMemo, useState } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { windowApi } from '../responses-attachments/contract.ts'

export function useLocalVideos(team: string | undefined, conversation: string, streaming: boolean) {
  const owner = useCurrentUser()?.id
  const scope = useMemo(
    () => (team && owner ? { team, conversation, owner } : null),
    [team, conversation, owner],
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
  }, [key, scope, streaming])

  return { scope, ids: snapshot?.key === key ? snapshot.ids : undefined }
}
