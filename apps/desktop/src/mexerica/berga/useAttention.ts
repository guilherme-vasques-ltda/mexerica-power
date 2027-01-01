import { useQuery } from '@tanstack/react-query'
import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react'

import { toast, toastManager } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { NOW, queryClient } from '../../lib/query/client'

import { dismissAttention, readDismissed, restoreAttention, visibleAttention } from './attention'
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

function updateDismissed(userId: string, teamId: string, keys: readonly string[]) {
  setAside.set(scopeOf(userId, teamId), keys)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

/**
 * Failed Tasks and paused routines that wait on the viewer, or null before the first read.
 * `dismiss` sets one aside on this device and offers a brief Undo for that occurrence.
 */
export function useAttention(teamId: string) {
  const userId = useCurrentUser()?.id ?? ''
  const { data } = useQuery(
    { ...attentionQuery(teamId, userId), enabled: Boolean(userId) },
    queryClient,
  )
  const aside = useSyncExternalStore(subscribe, () => dismissed(userId, teamId))
  const receipt = useRef<{ id?: string }>({})

  useLayoutEffect(
    () => () => {
      const current = receipt.current

      if (current.id) toastManager.close(current.id)
      receipt.current = {}
    },
    [teamId, userId],
  )

  const dismiss = useCallback(
    ({ key }: BergaAttentionItem) => {
      if (!userId || dismissed(userId, teamId).includes(key)) return
      const current = receipt.current

      updateDismissed(userId, teamId, dismissAttention(userId, teamId, key))
      if (current.id) toastManager.close(current.id)

      async function undo() {
        if (receipt.current !== current || current.id !== id) return
        try {
          // Read again so a resolved item, or a new occurrence with its own key, isn't restored.
          const query = attentionQuery(teamId, userId)

          await queryClient.cancelQueries({ queryKey: query.queryKey, exact: true })
          if (receipt.current !== current) return
          const items = await queryClient.fetchQuery({ ...query, ...NOW })

          if (receipt.current !== current) return
          if (!items.some((item) => item.key === key)) {
            toast.info(t('This notice is no longer available.'))

            return
          }
          updateDismissed(userId, teamId, restoreAttention(userId, teamId, key))
        } catch (error) {
          if (receipt.current === current)
            toast.apiError(t('Could not restore the notice'), error, {
              fallback: t('Check your connection and try again.'),
            })
        }
      }

      const id = toast.info(t('Notice dismissed'), undefined, {
        dedupe: false,
        timeoutMs: 5_000,
        action: { label: t('Undo'), onClick: () => void undo() },
      })

      current.id = id
    },
    [teamId, userId],
  )

  return { items: data ? visibleAttention(data, aside) : null, dismiss }
}
