import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { runtimeFallbackQuery } from '../../lib/query/runtime'

import { chainOrder, chainWrites, inChain, leaveWrites, moved } from './connectionOrder'

/**
 * The rows in the team's fallback order and the ones left out of it, with the moves that save
 * the new chain. Before the team has a chain, every row is in the order and a move starts one.
 */
export function useConnectionOrder(teamId: string | undefined, ids: readonly string[]) {
  const query = runtimeFallbackQuery(teamId ?? '')
  const { data: fallbacks } = useQuery({ ...query, enabled: Boolean(teamId) }, queryClient)
  const [saving, setSaving] = useState(false)
  const all = chainOrder(ids, fallbacks ?? {})
  const chained = inChain(ids, fallbacks ?? {})
  const order = chained.size ? all.filter((id) => chained.has(id)) : all
  const outside = chained.size ? all.filter((id) => !chained.has(id)) : []

  const save = async (
    writes: (current: NonNullable<typeof fallbacks>) => [string, string | null][],
  ) => {
    if (!teamId || !fallbacks || saving) return
    setSaving(true)
    try {
      for (const [runtimeId, next] of writes(fallbacks))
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
  const move = (index: number, step: -1 | 1) =>
    save((current) => chainWrites(moved(order, index, step), current))
  const leave = (id: string) => save((current) => leaveWrites(id, ids, current))
  const join = (id: string) => save((current) => chainWrites([...order, id], current))

  return {
    order,
    outside,
    move,
    leave,
    join,
    linked: chained.size > 0,
    ready: Boolean(fallbacks),
    saving,
  }
}
