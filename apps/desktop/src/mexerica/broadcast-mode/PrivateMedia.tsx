import clsx from 'clsx'
import { EyeOff } from 'lucide-react'
import { createContext, useContext } from 'react'

import { Button } from '../../components/ui/button'

import { useBroadcastModeEnabled } from './broadcastStore'
import { mediaLabel, PrivateMediaPosition } from './mediaLabel'
import { setPrivateMediaRevealed, usePrivateMediaRevealed } from './privateMediaStore'

import type { MediaKind } from './mediaLabel'
import type { ReactNode, SyntheticEvent } from 'react'

/** Inside an item that already has its own control. */
const InsidePrivateMedia = createContext(false)

const stop = (event: SyntheticEvent) => event.stopPropagation()

const COVER =
  'absolute inset-0 z-[1] h-full min-h-8 w-full min-w-8 flex-col gap-1 rounded-lg border border-line-control bg-surface-sunken p-1 text-secondary shadow-none @container enabled:hover:bg-surface-sunken enabled:hover:text-primary enabled:active:scale-100 focus-visible:ring-2 motion-reduce:transition-none forced-colors:border-[ButtonText] forced-colors:focus-visible:[outline:4px_solid_Highlight]'
const CORNER =
  'absolute z-[1] rounded-md border border-line-control bg-surface-raised p-0 text-secondary focus-visible:ring-2 motion-reduce:transition-none forced-colors:border-[ButtonText] forced-colors:focus-visible:[outline:4px_solid_Highlight]'

/** Shows or covers one item. Draws nothing while broadcast mode is off. */
export function PrivateMediaToggle({
  itemKey,
  kind = 'image',
  compact = false,
  coverClassName,
  revealedClassName,
}: {
  itemKey: string
  kind?: MediaKind
  /** A small thumbnail: the shown state takes a smaller corner. */
  compact?: boolean
  coverClassName?: string
  revealedClassName?: string
}) {
  const on = useBroadcastModeEnabled()
  const revealed = usePrivateMediaRevealed(itemKey)
  const position = useContext(PrivateMediaPosition)

  if (!on) return null
  const label = mediaLabel(kind, revealed, position)

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      aria-label={label}
      title={label}
      className={
        revealed
          ? clsx(
              CORNER,
              compact ? 'bottom-0 end-0 h-6 w-6' : 'end-1 top-1 h-8 w-8',
              revealedClassName,
            )
          : clsx(COVER, coverClassName)
      }
      onPointerDown={stop}
      onDoubleClick={stop}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
      }}
      onClick={(event) => {
        // The item may sit in a link or in something that opens the viewer.
        event.preventDefault()
        event.stopPropagation()
        setPrivateMediaRevealed(itemKey, !revealed)
      }}
    >
      <EyeOff aria-hidden className="size-4 shrink-0" />
      {!revealed && (
        <span aria-hidden className="hidden max-w-full truncate text-[12px] @[7rem]:block">
          {label}
        </span>
      )}
    </Button>
  )
}

/**
 * One image or preview that broadcast mode covers. `itemKey` is shared by every place that draws
 * the same file. With the mode off the wrappers take no part in layout.
 */
export function PrivateMedia({
  itemKey,
  kind,
  children,
  className = 'inline-block max-w-full align-middle',
  toggle = true,
  inert = true,
  compact,
  coverClassName,
}: {
  itemKey: string
  kind?: MediaKind
  children: ReactNode
  /** The box while the mode is on; it must take the size the child takes. */
  className?: string
  /** False where the control has to live elsewhere, as beside a button that holds the image. */
  toggle?: boolean
  /** False when the covered child also carries text that stays usable, as a link card. */
  inert?: boolean
  compact?: boolean
  coverClassName?: string
}) {
  const on = useBroadcastModeEnabled()
  const revealed = usePrivateMediaRevealed(itemKey)
  const inside = useContext(InsidePrivateMedia)
  const covered = on && !revealed

  return (
    <span
      data-private-area={inside ? undefined : ''}
      data-media-revealed={!inside && on && revealed ? '' : undefined}
      // An empty title keeps a tooltip naming the file from coming down from an ancestor.
      title={!inside && covered ? '' : undefined}
      className={on && !inside ? clsx('relative', className) : 'contents'}
    >
      <InsidePrivateMedia value>
        <span className="contents" inert={!inside && covered && inert}>
          {children}
        </span>
      </InsidePrivateMedia>
      {!inside && toggle && <PrivateMediaToggle {...{ itemKey, kind, compact, coverClassName }} />}
      {!inside && !toggle && covered && (
        <span aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
          <EyeOff className="size-4 text-secondary" />
        </span>
      )}
    </span>
  )
}
