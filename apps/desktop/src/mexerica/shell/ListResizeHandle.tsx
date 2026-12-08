// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

/**
 * The list card's resize handle, along the straight part of its trailing edge
 * (`.list-card-resize`). Pressing it starts the drag `useSidebarChrome` follows.
 * The visible pill stays centered on the card's trailing edge; the hit target
 * reaches across the desk gap beside the card so it is easy to grab.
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
      className="list-card-resize group absolute -right-2 z-10 flex w-2.5 cursor-col-resize items-center justify-center"
    >
      <div
        aria-hidden
        className={clsx(
          'h-9 w-1 rounded-full transition-colors duration-150 motion-reduce:transition-none',
          dragging ? 'bg-line-brand' : 'bg-line-control/40 group-hover:bg-line-brand/60',
        )}
      />
    </div>
  )
}
