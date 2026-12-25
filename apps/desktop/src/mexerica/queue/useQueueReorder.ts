import { useRef, useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { inOrder, movedOrder } from './reorder'

import type { HTMLAttributes } from 'react'

const MIME = 'application/x-mexerica-queued'

/** The queue as read, by its ids in order: a new read in another order replaces a local one. */
const readKey = (items: { id: string }[]) => items.map((item) => item.id).join('\n')

/**
 * Drag to reorder this person's waiting messages (MEP-162). The new order shows
 * at once and goes to the server; once it answers, the queue is read again and
 * its order shows. An order holds only over the queue as it was read when made: a
 * read that brings another order replaces it, and an older answer never overrides a newer drag.
 */
export function useQueueReorder<T extends { id: string }>(
  items: T[],
  sessionId: string | undefined,
  teamId: string | undefined,
  enabled: boolean,
) {
  const [order, setOrder] = useState<{ ids: string[]; over: string } | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const latest = useRef(0)
  const read = readKey(items)
  const shown = order?.over === read ? inOrder(items, order.ids) : items

  const reconcile = (request: number, room: string, base: string, fallback: string[] | null) =>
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

    setOrder({ ids, over: read })
    api.mexericaReorderQueue(sessionId, ids, teamId).then(
      (answer) => void reconcile(request, sessionId, read, answer.ids),
      (error: unknown) => {
        if (request === latest.current) setOrder(null)
        toast.apiError(t('Could not reorder the queue'), error, {
          fallback: t('Check your connection and try again.'),
        })
        void reconcile(request, sessionId, read, null)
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
