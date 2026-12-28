import clsx from 'clsx'
import { useState } from 'react'

import {
  beforeIdAt,
  dropIndexAt,
  isNoopDrop,
  moveAnnouncement,
  moveSection,
} from '../../views/settings/sectionOrderPresentation'
import { useSectionOrder } from '../../views/settings/useSectionOrder'

import { SectionPlaceContext } from './sectionArranging'
import { arrangeBlocks, defaultBlocks, isSessionBlock } from './sidebarSectionOrder'

import type { DragEvent, ReactNode } from 'react'

// Only a section's title row drops here, not a Bot's row.
export const SIDEBAR_SECTION_DRAG_TYPE = 'application/x-mexerica-sidebar-section'
const STORAGE_PREFIX = 'mexerica.botsSectionOrder.v1:'

export type ArrangedBlock = { id: string; label: string; node: ReactNode }

/**
 * The Bots list's sections in the order the person gave them, by dragging a title row or with
 * "Move up" and "Move down" in its menu.
 */
export function ArrangedSections({
  teamId,
  sessionIds,
  blocks,
  onSessionOrder,
}: {
  teamId: string
  sessionIds: string[]
  blocks: ArrangedBlock[]
  onSessionOrder: (ids: string[]) => void
}) {
  const saved = useSectionOrder(teamId, defaultBlocks(sessionIds), STORAGE_PREFIX)
  const [dragging, setDragging] = useState<string | null>(null)
  const [dropIndex, setDropIndex] = useState<number | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const order = arrangeBlocks(saved.order, sessionIds)
  const byId = new Map(blocks.map((block) => [block.id, block]))
  const shown = order.filter((id) => byId.has(id))

  const move = (id: string, beforeId: string | null) => {
    const next = moveSection(order, id, beforeId)

    if (next.join() === order.join()) return
    const placed = moveSection(shown, id, beforeId)
    const sessions = next.filter(isSessionBlock)

    setAnnouncement(
      moveAnnouncement(byId.get(id)?.label ?? '', placed.indexOf(id) + 1, placed.length),
    )
    saved.onChange(next)
    if (sessions.join() !== sessionIds.join()) onSessionOrder(sessions)
  }
  const endDrag = () => {
    setDragging(null)
    setDropIndex(null)
  }
  const onDragStart = (event: DragEvent<HTMLDivElement>) => {
    const handle = event.target as HTMLElement
    const block = handle.closest<HTMLElement>('[data-section-block]')

    if (!handle.hasAttribute?.('data-section-handle') || !block) return
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(SIDEBAR_SECTION_DRAG_TYPE, block.dataset.sectionBlock ?? '')
    setDragging(block.dataset.sectionBlock ?? null)
  }
  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (dragging === null || !event.dataTransfer.types.includes(SIDEBAR_SECTION_DRAG_TYPE)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const rects = [...event.currentTarget.querySelectorAll('[data-section-block]')].map((block) =>
      block.getBoundingClientRect(),
    )
    const index = dropIndexAt(event.clientY, rects)

    setDropIndex(isNoopDrop(shown.indexOf(dragging), index) ? null : index)
  }

  return (
    <div
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={endDrag}
      onDrop={(event) => {
        if (dragging !== null && dropIndex !== null) {
          event.preventDefault()
          move(dragging, beforeIdAt(shown, dropIndex))
        }
        endDrag()
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropIndex(null)
      }}
    >
      {shown.map((id, index) => (
        <div
          key={id}
          data-section-block={id}
          className={clsx('relative', dragging === id && 'opacity-40')}
        >
          {dropIndex === index && <DropLine className="top-0" />}
          {dropIndex === shown.length && index === shown.length - 1 && (
            <DropLine className="bottom-0" />
          )}
          <SectionPlaceContext.Provider
            value={
              saved.editable && shown.length > 1
                ? {
                    canMoveUp: index > 0,
                    canMoveDown: index < shown.length - 1,
                    move: (step) =>
                      move(id, beforeIdAt(shown, step === -1 ? index - 1 : index + 2)),
                  }
                : null
            }
          >
            {byId.get(id)?.node}
          </SectionPlaceContext.Provider>
        </div>
      ))}
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </div>
  )
}

function DropLine({ className }: { className: string }) {
  return (
    <div
      aria-hidden="true"
      data-section-drop-line=""
      className={clsx(
        'pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-action-primary',
        className,
      )}
    />
  )
}
