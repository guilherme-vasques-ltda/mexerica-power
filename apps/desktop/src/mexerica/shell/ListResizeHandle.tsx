import clsx from 'clsx'

/**
 * The list card's resize handle, along the straight part of its trailing edge
 * (`.list-card-resize`). Pressing it starts the drag `useSidebarChrome` follows.
 * The visible line stays 2px on the card's edge; the area that takes the press
 * reaches 8px further, across the desk gap beside the card, so it is easy to find.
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
      data-list-resize-handle=""
      className="list-card-resize group absolute -right-2 z-10 w-2.5 cursor-col-resize"
    >
      <div
        aria-hidden
        className={clsx(
          'absolute inset-y-0 right-2 w-0.5',
          dragging ? 'bg-action-primary/30' : 'group-hover:bg-state-hover',
        )}
      />
    </div>
  )
}
