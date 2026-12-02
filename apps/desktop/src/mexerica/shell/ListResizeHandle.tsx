import clsx from 'clsx'

/**
 * The list card's resize handle, along the straight part of its trailing edge
 * (`.list-card-resize`). Pressing it starts the drag `useSidebarChrome` follows.
 */
export function ListResizeHandle({
  dragging,
  onStart,
}: {
  dragging: boolean
  onStart: () => void
}) {
  return (
    <div
      onMouseDown={onStart}
      className={clsx(
        'list-card-resize absolute right-0 w-0.5 cursor-col-resize z-10',
        dragging ? 'bg-action-primary/30' : 'hover:bg-state-hover',
      )}
    />
  )
}
