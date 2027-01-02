import { useId } from 'react'

import { RAIL_ICON_TONE } from './railIconTones'

import type { ReactNode } from 'react'

type RailIconProps = { className?: string }

/** A mask id for `url(#…)`: React's ids may carry characters a reference does not take. */
function useMaskId(name: string): string {
  return `rail-${name}-${useId().replace(/[^\w-]/g, '')}`
}

/**
 * A filled 24×24 icon in `currentColor`. `cutout` is drawn in black inside a
 * mask, so the eyes, the check and the notch are see-through on any tile.
 */
function FilledIcon({
  name,
  className,
  cutout,
  children,
}: RailIconProps & {
  name: string
  cutout?: ReactNode
  children: (mask: string | undefined) => ReactNode
}) {
  const id = useMaskId(name)

  return (
    <svg
      aria-hidden
      focusable="false"
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      data-rail-icon={name}
    >
      {cutout && (
        <defs>
          <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
            <rect width="24" height="24" fill="white" />
            <g fill="black" stroke="black">
              {cutout}
            </g>
          </mask>
        </defs>
      )}
      {children(cutout ? `url(#${id})` : undefined)}
    </svg>
  )
}

const CUT_STROKE = {
  fill: 'none',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

/** Bots: the brand's fruit with its leaf, and two eyes cut out of it. */
export function BotsIcon({ className }: RailIconProps) {
  return (
    <FilledIcon
      name="bots"
      className={className}
      cutout={
        <>
          <rect x="8.6" y="11.7" width="2.1" height="4" rx="1.05" stroke="none" />
          <rect x="13.3" y="11.7" width="2.1" height="4" rx="1.05" stroke="none" />
        </>
      }
    >
      {(mask) => (
        <>
          <path
            mask={mask}
            d="M12 7c4.7 0 8.3 2.9 8.3 6.8S16.7 20.5 12 20.5 3.7 17.7 3.7 13.8 7.3 7 12 7Z"
          />
          <path d="M12 6.2c1.2-2.3 3.8-3 5.8-2-.7 2.3-3.1 3.3-5.8 2Z" />
        </>
      )}
    </FilledIcon>
  )
}

/** Tasks: two stacked pills, the first one done. */
export function TasksIcon({ className }: RailIconProps) {
  return (
    <FilledIcon
      name="tasks"
      className={className}
      cutout={<path d="M6.3 7.3l1.2 1.2 2.1-2.4" {...CUT_STROKE} />}
    >
      {(mask) => (
        <>
          <rect mask={mask} x="3.5" y="4" width="17" height="6.5" rx="3.25" />
          <rect
            x="3.5"
            y="13.5"
            width="17"
            height="6.5"
            rx="3.25"
            fillOpacity={RAIL_ICON_TONE.soft}
          />
        </>
      )}
    </FilledIcon>
  )
}

/** Inbox: a tray with something arriving in it. */
export function InboxIcon({ className }: RailIconProps) {
  return (
    <FilledIcon
      name="inbox"
      className={className}
      cutout={<path d="M8.3 14.2l1.1 1.9h5.2l1.1-1.9" {...CUT_STROKE} />}
    >
      {(mask) => (
        <>
          <path
            mask={mask}
            d="M3.5 14 6.2 9.5h11.6L20.5 14v4.5A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5Z"
          />
          <circle cx="12" cy="5" r="2.6" fillOpacity={RAIL_ICON_TONE.soft} />
        </>
      )}
    </FilledIcon>
  )
}

/** Stats: three rising rounded bars, lightest to solid. */
export function StatsIcon({ className }: RailIconProps) {
  return (
    <FilledIcon name="stats" className={className}>
      {() => (
        <>
          <rect x="4" y="13" width="4.2" height="7.5" rx="2.1" fillOpacity={RAIL_ICON_TONE.soft} />
          <rect x="9.9" y="9" width="4.2" height="11.5" rx="2.1" fillOpacity={RAIL_ICON_TONE.mid} />
          <rect x="15.8" y="4.5" width="4.2" height="16" rx="2.1" />
        </>
      )}
    </FilledIcon>
  )
}
