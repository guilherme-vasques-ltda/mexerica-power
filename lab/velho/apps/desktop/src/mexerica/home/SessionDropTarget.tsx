import { useRef, useState } from 'react'

import { SESSION_DRAG_TYPE } from '../../app/workspace/splitLayout'

import type { ReactNode } from 'react'

/** The id of the conversation a dragged row carries, or null when it is no row's drag. */
function draggedSession(event: { dataTransfer: DataTransfer }, teamId: string): string | null {
  try {
    const raw = event.dataTransfer.getData(SESSION_DRAG_TYPE)
    const value = JSON.parse(raw) as { sessionId?: unknown; teamId?: unknown } | null

    return value && typeof value.sessionId === 'string' && value.teamId === teamId
      ? value.sessionId
      : null
  } catch {
    return null
  }
}

/**
 * A place a Bot's row can be dropped on, lit while one is over it. It hands the conversation the
 * row carries back; the caller decides whether that is one of the Bots on screen.
 */
export function SessionDropTarget({
  teamId,
  onDropSession,
  children,
}: {
  teamId: string
  onDropSession: (sessionId: string) => void
  children: ReactNode
}) {
  const [over, setOver] = useState(false)
  // dragenter and dragleave fire for every child crossed, so count them.
  const depth = useRef(0)
  const carries = (event: { dataTransfer: DataTransfer }) =>
    event.dataTransfer.types.includes(SESSION_DRAG_TYPE)

  return (
    <div
      data-session-drop=""
      data-session-over={over ? '' : undefined}
      className="rounded-lg transition-colors duration-150 data-[session-over]:bg-state-hover data-[session-over]:ring-1 data-[session-over]:ring-inset data-[session-over]:ring-line-focus"
      onDragEnter={(event) => {
        if (!carries(event)) return
        event.preventDefault()
        depth.current += 1
        setOver(true)
      }}
      onDragOver={(event) => {
        if (!carries(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      }}
      onDragLeave={(event) => {
        if (!carries(event)) return
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setOver(false)
      }}
      onDrop={(event) => {
        depth.current = 0
        setOver(false)
        const sessionId = draggedSession(event, teamId)

        if (!sessionId) return
        event.preventDefault()
        event.stopPropagation()
        onDropSession(sessionId)
      }}
    >
      {children}
    </div>
  )
}
