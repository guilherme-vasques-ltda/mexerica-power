// Original clean-room implementation for Mexerica (MEP-898).
import { useCallback, useEffect, useRef, useState } from 'react'

import type {
  MessageSearchHit,
  MessageSearchIpcResponse,
} from '../../../shared/mexerica/message-search'

const INITIAL_LIMIT = 20

type SearchState = {
  key: string
  hits: MessageSearchHit[]
  cursor: string | null
  hasMore: boolean
  indexingPending: boolean
  error: boolean
}

const EMPTY_STATE: SearchState = {
  key: '',
  hits: [],
  cursor: null,
  hasMore: false,
  indexingPending: false,
  error: false,
}

function hitKey(hit: Pick<MessageSearchHit, 'sessionId' | 'messageId'>): string {
  return `${hit.sessionId}:${hit.messageId}`
}

function mergeUniqueHits(
  existing: readonly MessageSearchHit[],
  incoming: readonly MessageSearchHit[],
): MessageSearchHit[] {
  const seen = new Set(existing.map(hitKey))
  const next = [...existing]

  for (const hit of incoming) {
    const key = hitKey(hit)

    if (seen.has(key)) continue
    seen.add(key)
    next.push(hit)
  }

  return next
}

function invokeMessageSearch(
  teamId: string,
  params: { q: string; ownerId?: string; limit: number; cursor?: string },
): Promise<MessageSearchIpcResponse> | null {
  const bridge = (window as { api?: typeof window.api }).api

  return bridge ? bridge.mexericaSearchMessages(teamId, params) : null
}

export function useMessageSearch(args: {
  teamId: string
  query: string
  ownerId?: string
  enabled: boolean
}) {
  const { teamId, query, ownerId, enabled } = args
  const trimmed = query.trim()
  const active = enabled && trimmed.length > 0
  const queryKey = active ? `${teamId}:${ownerId ?? ''}:${trimmed}` : ''
  const [state, setState] = useState<SearchState>(EMPTY_STATE)
  const [loadingMore, setLoadingMore] = useState(false)
  const generationRef = useRef(0)
  const moreInFlightRef = useRef(false)

  useEffect(() => {
    const generation = generationRef.current + 1

    generationRef.current = generation
    moreInFlightRef.current = false
    if (!active) return
    const pending = invokeMessageSearch(teamId, { q: trimmed, ownerId, limit: INITIAL_LIMIT })

    if (!pending) return

    void pending
      .then((res) => {
        if (generationRef.current !== generation) return
        if (!res.ok) {
          setState({
            key: queryKey,
            hits: [],
            cursor: null,
            hasMore: false,
            indexingPending: false,
            // 404 means the connected backend predates MEP-898: degrade silently.
            error: res.status !== 404,
          })

          return
        }
        setState({
          key: queryKey,
          hits: mergeUniqueHits([], res.value.hits),
          cursor: res.value.nextCursor,
          hasMore: res.value.hasMore,
          indexingPending: res.value.indexingPending,
          error: false,
        })
      })
      .catch(() => {
        if (generationRef.current !== generation) return
        setState({ ...EMPTY_STATE, key: queryKey, error: true })
      })
  }, [active, ownerId, queryKey, teamId, trimmed])

  const loadMore = useCallback(async () => {
    const currentCursor = state.key === queryKey ? state.cursor : null

    if (!active || !currentCursor || moreInFlightRef.current) return
    const pending = invokeMessageSearch(teamId, {
      q: trimmed,
      ownerId,
      limit: INITIAL_LIMIT,
      cursor: currentCursor,
    })

    if (!pending) return
    const generation = generationRef.current

    moreInFlightRef.current = true
    setLoadingMore(true)
    try {
      const res = await pending

      if (generationRef.current !== generation) return
      if (!res.ok) {
        setState((prev) => ({ ...prev, hasMore: false, error: res.status !== 404 }))

        return
      }
      setState((prev) => ({
        ...prev,
        key: queryKey,
        hits: mergeUniqueHits(prev.hits, res.value.hits),
        cursor: res.value.nextCursor,
        hasMore: res.value.hasMore,
        indexingPending: res.value.indexingPending,
      }))
    } catch {
      if (generationRef.current === generation) {
        setState((prev) => ({ ...prev, error: true }))
      }
    } finally {
      if (generationRef.current === generation) {
        moreInFlightRef.current = false
        setLoadingMore(false)
      }
    }
  }, [active, ownerId, queryKey, state.cursor, state.key, teamId, trimmed])

  const settled = active && state.key === queryKey
  const bridge = (window as { api?: { mexericaSearchMessages?: unknown } }).api
  const hasBridge = typeof bridge?.mexericaSearchMessages === 'function'

  return {
    hits: settled ? state.hits : [],
    loading: active && hasBridge && state.key !== queryKey,
    loadingMore: settled ? loadingMore : false,
    error: settled ? state.error : false,
    hasMore: settled ? state.hasMore : false,
    indexingPending: settled ? state.indexingPending : false,
    loadMore,
  }
}
