import { useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { appendImageReferences } from './advanced-image-form'

import type { ChatImageScope } from '../../../shared/mexerica/chat-images'
import type { ChatImageOutputDraft, ChatImageReferenceItem } from './ChatImageAdvancedControls'

const defaultOutput = { aspectRatio: '1:1', resolution: '1K', preview: false } as const

export function useChatImageReferences(scope: ChatImageScope) {
  const { teamId, sessionId } = scope
  const [items, setItems] = useState<readonly ChatImageReferenceItem[]>([])
  const [output, setOutput] = useState<ChatImageOutputDraft>(defaultOutput)
  const [picking, setPicking] = useState(false)
  const current = useRef({ round: 0, items, picking: false })

  useEffect(() => {
    const state = current.current

    return () => {
      state.round++
      state.picking = false
      const ids = state.items.filter(({ kind }) => kind === 'file').map(({ id }) => id)

      state.items = []
      if (ids.length)
        void window.api.imageStudioReleaseFiles?.({ teamId, sessionId }, ids).catch(() => {})
    }
  }, [teamId, sessionId])

  function change(next: readonly ChatImageReferenceItem[]) {
    const ids = current.current.items
      .filter(
        (item) =>
          item.kind === 'file' && !next.some(({ kind, id }) => kind === 'file' && id === item.id),
      )
      .map(({ id }) => id)

    if (ids.length) void window.api.imageStudioReleaseFiles?.(scope, ids).catch(() => {})
    current.current.items = next
    setItems(next)
  }

  function reset(seed?: ChatImageReferenceItem) {
    current.current.round++
    current.current.picking = false
    setPicking(false)
    setOutput(defaultOutput)
    change(seed ? [seed] : [])
  }

  function add(item: ChatImageReferenceItem, limit: number) {
    const next = appendImageReferences(current.current.items, [item], limit)

    if (next) change(next)
  }

  async function pick(limit: number) {
    const api = window.api

    if (!api.imageStudioChooseFiles || current.current.picking) return
    const remaining = limit - current.current.items.length

    if (remaining <= 0) return
    current.current.picking = true
    const round = ++current.current.round

    setPicking(true)
    try {
      const result = await api.imageStudioChooseFiles(scope, remaining)

      if (!result.ok) {
        if (round === current.current.round && result.reason !== 'cancelled')
          toast.error(
            t(
              'Could not add the selected images. Choose PNG, JPEG or WebP files within the limit.',
            ),
          )

        return
      }
      const next =
        round === current.current.round &&
        appendImageReferences(
          current.current.items,
          result.files.map(
            ({ id, name }) => ({ kind: 'file', id, label: name || t('Image') }) as const,
          ),
          limit,
        )

      if (next) change(next)
      else
        void api
          .imageStudioReleaseFiles?.(
            scope,
            result.files.map(({ id }) => id),
          )
          .catch(() => {})
    } catch (error) {
      if (round === current.current.round)
        toast.apiError(
          t('Could not add the selected images. Choose PNG, JPEG or WebP files within the limit.'),
          error,
        )
    } finally {
      if (round === current.current.round) {
        current.current.picking = false
        setPicking(false)
      }
    }
  }

  return { items, output, setOutput, picking, change, reset, add, pick }
}
