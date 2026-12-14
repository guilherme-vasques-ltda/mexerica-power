import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { mergeLines, readCaptainChat, readCaptains } from './captain-chat-client'

import type { ChatLine } from './captain-chat-client'

const POLL = 5_000

type Thread = { lines: ChatLine[]; older: string | null; partial: boolean }
const EMPTY: Thread = { lines: [], older: null, partial: false }

/** The captains of a linked Capy project, and the chosen one's messages while the panel is open. */
export function useCaptainChat(teamId: string, connectionId: string) {
  const userId = useCurrentUser()?.id ?? ''
  const captains = useQuery(
    {
      queryKey: [...queryKeys.team(teamId), 'mexerica-projects', userId, 'captains', connectionId],
      queryFn: () => readCaptains(teamId, connectionId),
      enabled: Boolean(userId),
      staleTime: 60_000,
      refetchInterval: 60_000,
      retry: false,
    },
    queryClient,
  )
  const [chosen, setChosen] = useState<string | null>(null)
  const list = captains.data ?? []
  const captain =
    list.find((item) => item.id === chosen) ?? list.find((item) => item.needsYou) ?? list[0]
  const [pages, setPages] = useState<Record<string, Thread>>({})
  const [failed, setFailed] = useState(false)
  const newer = useRef<Record<string, string | null>>({})
  const id = captain?.id
  const shown = (id && pages[id]) || EMPTY
  const patch = (key: string, change: (thread: Thread) => Thread) =>
    setPages((current) => ({ ...current, [key]: change(current[key] ?? EMPTY) }))

  const refresh = useCallback(async () => {
    if (!id) return
    try {
      const from = newer.current[id]
      const page = await readCaptainChat(teamId, connectionId, id, from ? { after: from } : {})

      newer.current[id] = page.newer ?? from ?? null
      setPages((current) => {
        const thread = current[id]

        return {
          ...current,
          [id]: thread
            ? { ...thread, lines: mergeLines(thread.lines, page.messages) }
            : { lines: page.messages, older: page.older, partial: page.partial },
        }
      })
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [teamId, connectionId, id])

  useEffect(() => {
    if (!id) return
    void refresh()
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') void refresh()
    }, POLL)

    return () => clearInterval(timer)
  }, [id, refresh])

  const loadOlder = async () => {
    if (!id || !shown.older) return
    const page = await readCaptainChat(teamId, connectionId, id, { before: shown.older })

    patch(id, (thread) => ({
      ...thread,
      older: page.older,
      lines: mergeLines(thread.lines, page.messages, true),
    }))
  }

  return {
    captains: list,
    loading: captains.isPending,
    unavailable: captains.isError,
    captain,
    choose: setChosen,
    lines: shown.lines,
    older: Boolean(shown.older),
    partial: shown.partial,
    failed,
    loadOlder,
    refresh,
    refetchCaptains: captains.refetch,
  }
}
