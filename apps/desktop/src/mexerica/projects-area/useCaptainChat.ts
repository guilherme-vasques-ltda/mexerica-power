import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { mergeLines, readCaptainChat, readCaptains } from './captain-chat-client'

import type { ChatLine } from './captain-chat-client'

const POLL = 5_000
const MAX_POLL = 60_000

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
  const pagesRef = useRef(pages)

  useEffect(() => {
    pagesRef.current = pages
  }, [pages])
  const [failed, setFailed] = useState(false)
  const newer = useRef<Record<string, string | null>>({})
  const id = captain?.id
  const shown = (id && pages[id]) || EMPTY
  const patch = (key: string, change: (thread: Thread) => Thread) =>
    setPages((current) => ({ ...current, [key]: change(current[key] ?? EMPTY) }))

  // Says whether anything new came in, so the panel reads more often while the talk is going on.
  const refresh = useCallback(async (): Promise<boolean> => {
    if (!id) return false
    try {
      const from = newer.current[id]
      const page = await readCaptainChat(teamId, connectionId, id, from ? { after: from } : {})

      newer.current[id] = page.newer ?? from ?? null
      const known = new Set((pagesRef.current[id]?.lines ?? []).map((line) => line.id))
      const fresh = page.messages.some((line) => !known.has(line.id))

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

      return fresh
    } catch {
      setFailed(true)

      return false
    }
  }, [teamId, connectionId, id])

  // Reads again after 5 s, twice as late each time nothing changed (up to a minute), and not at
  // all while the window is hidden; coming back, or sending, starts over at 5 s.
  const delay = useRef(POLL)
  const wake = useRef<() => void>(() => {})

  useEffect(() => {
    if (!id) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      timer = undefined
      if (stopped || document.visibilityState === 'hidden') return
      const fresh = await refresh()

      delay.current = fresh ? POLL : Math.min(delay.current * 2, MAX_POLL)
      if (!stopped) timer = setTimeout(() => void tick(), delay.current)
    }
    const restart = () => {
      delay.current = POLL
      if (timer) clearTimeout(timer)
      void tick()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !timer) restart()
    }

    wake.current = restart
    restart()
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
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
    /** After sending or stopping: read the talk and the captain again right away. */
    nudge: () => {
      wake.current()
      void captains.refetch()
    },
  }
}
