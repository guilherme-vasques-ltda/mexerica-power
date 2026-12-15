import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState } from 'react'

import { api, isConversationUnavailable, isSessionRejected, parseAtlasError } from '../../api'
import { useStableCallback } from '../../hooks/useStableCallback'
import { queryKeys } from '../../lib/query/keys'
import { unsavedChanges } from '../../lib/unsavedChanges'

import type { ChannelGuide } from '../../api'

type Edit = { baseline: ChannelGuide; draft: string; error?: 'save' | 'conflict' }

export function useChannelGuide(scope: {
  userId: string
  teamId: string
  channelId: string
  paneId: string
  tabId?: string
  id: string
  visible: boolean
}) {
  const { userId, teamId, channelId, paneId, tabId, id, visible } = scope
  const client = useQueryClient()
  const key = queryKeys.channelGuide(teamId, userId, channelId)
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      try {
        return await api.agentGetChannelGuide(channelId, teamId)
      } catch (error) {
        if (isConversationUnavailable(error) || isSessionRejected(error)) return null
        throw error
      }
    },
    enabled: visible,
    gcTime: 0,
    retry: false,
    // Revoked readers may no longer be eligible to receive a change notification.
    refetchInterval: 30_000,
    refetchOnWindowFocus: 'always',
  })
  const [storedEdit, setEdit] = useState<Edit | null>(null)
  const [saving, setSaving] = useState(false)
  const pending = useRef<Promise<boolean> | null>(null)
  const latest = query.data
  const edit = latest === null ? null : storedEdit

  if (latest === null && storedEdit) setEdit(null)
  const dirty = Boolean(edit && edit.draft !== edit.baseline.guide)
  const conflict = Boolean(
    edit &&
    (edit.error === 'conflict' ||
      (dirty && latest && latest.guideRevision !== edit.baseline.guideRevision)),
  )
  const canSave = Boolean(
    latest?.canEdit &&
    edit &&
    dirty &&
    !saving &&
    !conflict &&
    edit.draft.length <= latest.maxLength,
  )
  // A clean editor can track another window’s save until the user types.
  const baseline = edit && (dirty ? edit.baseline : (latest ?? edit.baseline))
  const draft = edit && (dirty ? edit.draft : (baseline?.guide ?? ''))

  function setDraft(value: string) {
    if (edit && baseline && !saving) setEdit({ ...edit, baseline, draft: value })
  }

  const discard = useStableCallback(() => setEdit(null))
  const save = useStableCallback((): Promise<boolean> => {
    if (pending.current) return pending.current
    if (!dirty) return Promise.resolve(true)
    if (!canSave || !edit) return Promise.resolve(false)
    const input = { guide: edit.draft, guideRevision: edit.baseline.guideRevision }

    const received = (guide: ChannelGuide | null | undefined) =>
      guide?.guideRevision === input.guideRevision + 1 &&
      guide.guide === input.guide.replace(/\r\n?/g, '\n').trim()

    setSaving(true)
    const request = async () => {
      try {
        if (edit.error === 'save') {
          const { data: current } = await query.refetch()

          if (received(current)) {
            setEdit(null)

            return true
          }
          if (current === null) return false
          if (current && current.guideRevision !== input.guideRevision) {
            setEdit({ ...edit, error: 'conflict' })

            return false
          }
        }
        const updated = await api.agentUpdateChannelGuide(channelId, teamId, input)

        await client.cancelQueries({ queryKey: key, exact: true })
        // A logout or pane teardown may have removed this observer during the write.
        if (client.getQueryCache().find({ queryKey: key })?.getObserversCount()) {
          client.setQueryData(key, updated)
          void client.invalidateQueries({ queryKey: key, exact: true })
        }
        setEdit(null)

        return true
      } catch (error) {
        const server = await query.refetch()
        const stale = parseAtlasError(error).code === 'guide_conflict'

        // The write may have succeeded before the connection dropped.
        if (!stale && received(server.data)) {
          setEdit(null)

          return true
        }
        setEdit((current) => current && { ...current, error: stale ? 'conflict' : 'save' })

        return false
      } finally {
        pending.current = null
        setSaving(false)
      }
    }
    const task = request()

    pending.current = task

    return task
  })
  const isDirty = useStableCallback(() => dirty)
  const inFlight = useStableCallback(() => pending.current)
  const guarded = dirty || saving

  useLayoutEffect(() => {
    if (guarded)
      return unsavedChanges.register({
        id,
        paneId,
        tabId,
        dirty: isDirty,
        pending: inFlight,
        save,
        discard,
      })
  }, [guarded, id, paneId, tabId, isDirty, inFlight, save, discard])

  return {
    latest,
    draft,
    loading: query.isPending,
    loadError: query.isError || latest === null,
    saveError: edit?.error === 'save',
    saving,
    conflict,
    canSave,
    save,
    discard,
    setDraft,
    begin: () => {
      if (latest?.canEdit) setEdit({ baseline: latest, draft: latest.guide })
    },
    reload: () => {
      void query.refetch()
    },
  }
}
