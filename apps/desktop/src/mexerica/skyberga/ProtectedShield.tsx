import clsx from 'clsx'
import { Shield } from 'lucide-react'

import { sky } from './copy.ts'

// The brand's Night, Cream and Brown, the same in both themes. A shield is never Orange:
// Orange means "Skyberga is pointing here", and here it is doing nothing at all.
const NIGHT = '27, 21, 17'
const CREAM = '#FFF8EE'
const BROWN = '#2A1C14'
const HATCH = `repeating-linear-gradient(135deg, rgba(${NIGHT}, 0.94) 0 7px, rgba(${NIGHT}, 0.8) 7px 14px)`

/**
 * What covers a protected app or a password field while pointing: a Night hatch with a Cream
 * label. Nothing under it was read, so there is nothing under it to show.
 */
export function ProtectedShield({
  narrow = false,
  className,
}: {
  /** A narrow area only fits the one word. */
  narrow?: boolean
  className?: string
}) {
  const label = sky('Protected · nothing here is captured')

  return (
    <div
      role="img"
      aria-label={label}
      data-shield
      className={clsx('flex items-center justify-center rounded-[11px] p-3', className)}
      style={{
        backgroundImage: HATCH,
        border: `1px solid rgb(${NIGHT})`,
        boxShadow: `inset 0 0 0 1.5px ${CREAM}`,
      }}
    >
      <span
        aria-hidden
        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-bold"
        style={{ backgroundColor: CREAM, color: BROWN }}
      >
        <Shield size={13} />
        {narrow ? sky('Protected') : label}
      </span>
    </div>
  )
}
