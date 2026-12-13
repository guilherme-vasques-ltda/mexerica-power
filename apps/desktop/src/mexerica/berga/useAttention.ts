import { useQuery } from '@tanstack/react-query'
import { useCallback, useSyncExternalStore } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

import { dismissAttention, readDismissed, visibleAttention } from './attention'
import { attentionQuery } from './queries'

import type { BergaAttentionItem } from './contract'

// What this device set aside, by person and team, shared by the badge and the Inbox page.
const setAside = new Map<string, readonly string[]>()
const listeners = new Set<() => void>()

const scopeOf = (userId: string, teamId: string) => `${userId}:${teamId}`

function dismissed(userId: string, teamId: string) {
  const scope = scopeOf(userId, teamId)
  const known = setAside.get(scope)

  if (known) return known
  const saved = readDismissed(userId, teamId)

  setAside.set(scope, saved)

  return saved
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

/**
 * Failed Tasks and paused routines that wait on the viewer, or null before the first read.
 * `dismiss` sets one aside on this device; it comes back only if the case happens again.
 */
export function useAttention(teamId: string) {
  const userId = useCurrentUser()?.id ?? ''
  const { data } = useQuery(
    { ...attentionQuery(teamId, userId), enabled: Boolean(userId) },
    queryClient,
  )
  const aside = useSyncExternalStore(subscribe, () => dismissed(userId, teamId))
  const dismiss = useCallback(
    (item: BergaAttentionItem) => {
      setAside.set(scopeOf(userId, teamId), dismissAttention(userId, teamId, item.key))
      for (const listener of listeners) listener()
    },
    [userId, teamId],
  )

  return { items: data ? visibleAttention(data, aside) : null, dismiss }
}
