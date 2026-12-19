import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { runtimeFallbackQuery } from '../../lib/query/runtime'

import { chainOrder, chainWrites, moved } from './connectionOrder'

/** The rows in the team's fallback order, and a move that saves the new chain. */
export function useConnectionOrder(teamId: string | undefined, ids: readonly string[]) {
  const query = runtimeFallbackQuery(teamId ?? '')
  const { data: fallbacks } = useQuery({ ...query, enabled: Boolean(teamId) }, queryClient)
  const [saving, setSaving] = useState(false)
  const order = chainOrder(ids, fallbacks ?? {})

  const move = async (index: number, step: -1 | 1) => {
    if (!teamId || !fallbacks || saving) return
    setSaving(true)
    try {
      for (const [runtimeId, next] of chainWrites(moved(order, index, step), fallbacks))
        await api.atlasPutRuntimeFallback(teamId, runtimeId, next)
    } catch (cause) {
      toast.apiError(t('Could not save the order'), cause, {
        fallback: t('Try again in a moment.'),
      })
    } finally {
      await queryClient.invalidateQueries({ queryKey: query.queryKey })
      setSaving(false)
    }
  }

  return { order, move, ready: Boolean(fallbacks), saving }
}
