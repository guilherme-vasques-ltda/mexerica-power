import { useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { inOrder, movedOrder } from './reorder'

import type { HTMLAttributes } from 'react'

const MIME = 'application/x-mexerica-queued'

/**
 * Drag to reorder this person's waiting messages (MEP-162). The new order shows
 * at once and goes to the server; a refusal puts the server's order back.
 */
export function useQueueReorder<T extends { id: string }>(
  items: T[],
  sessionId: string | undefined,
  teamId: string | undefined,
  enabled: boolean,
) {
  const [order, setOrder] = useState<string[] | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const shown = inOrder(items, order)

  const drop = (target: string) => {
    const moved = dragging

    setDragging(null)
    setOver(null)
    if (!moved || !sessionId) return
    const current = shown.map((item) => item.id)
    const ids = movedOrder(current, moved, target)

    if (ids === current) return
    setOrder(ids)
    api.mexericaReorderQueue(sessionId, ids, teamId).then(
      (answer) => setOrder(answer.ids),
      (error: unknown) => {
        setOrder(null)
        toast.apiError(t('Could not reorder the queue'), error)
      },
    )
  }

  const itemProps = (id: string): HTMLAttributes<HTMLDivElement> => ({
    draggable: true,
    'aria-grabbed': dragging === id,
    style: {
      cursor: 'grab',
      opacity: dragging === id ? 0.5 : undefined,
      outline:
        over === id && dragging !== id ? '1px solid rgb(var(--color-line-focus))' : undefined,
    },
    onDragStart: (event) => {
      event.dataTransfer.setData(MIME, id)
      event.dataTransfer.effectAllowed = 'move'
      setDragging(id)
    },
    onDragOver: (event) => {
      if (!dragging) return
      event.preventDefault()
      setOver(id)
    },
    onDrop: (event) => {
      event.preventDefault()
      drop(id)
    },
    onDragEnd: () => {
      setDragging(null)
      setOver(null)
    },
  })

  return enabled && sessionId ? { items: shown, itemProps } : { items, itemProps: undefined }
}
