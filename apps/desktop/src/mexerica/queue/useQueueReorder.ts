import { useRef, useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { inOrder, movedOrder } from './reorder'

import type { HTMLAttributes } from 'react'

const MIME = 'application/x-mexerica-queued'

/**
 * Drag to reorder this person's waiting messages (MEP-162). The new order shows
 * at once and goes to the server; once it answers, the queue is read again and
 * its order shows. An order holds only over the list it was made for: the next
 * read of the queue replaces it, and an older answer never overrides a newer drag.
 */
export function useQueueReorder<T extends { id: string }>(
  items: T[],
  sessionId: string | undefined,
  teamId: string | undefined,
  enabled: boolean,
) {
  const [order, setOrder] = useState<{ ids: string[]; over: T[] } | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const latest = useRef(0)
  const shown = order?.over === items ? inOrder(items, order.ids) : items

  const reconcile = (request: number, room: string, base: T[], fallback: string[] | null) =>
    api.agentListQueue(room, teamId).then(
      ({ messages }) => {
        if (request !== latest.current) return
        const ids = messages.filter((message) => message.mine).map((message) => message.id)

        setOrder({ ids, over: base })
      },
      () => {
        if (request === latest.current) setOrder(fallback ? { ids: fallback, over: base } : null)
      },
    )

  const drop = (target: string) => {
    const moved = dragging

    setDragging(null)
    setOver(null)
    if (!moved || !sessionId) return
    const before = shown.map((item) => item.id)
    const ids = movedOrder(before, moved, target)

    if (ids === before) return
    const request = ++latest.current

    setOrder({ ids, over: items })
    api.mexericaReorderQueue(sessionId, ids, teamId).then(
      (answer) => void reconcile(request, sessionId, items, answer.ids),
      (error: unknown) => {
        if (request === latest.current) setOrder(null)
        toast.apiError(t('Could not reorder the queue'), error)
        void reconcile(request, sessionId, items, null)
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
