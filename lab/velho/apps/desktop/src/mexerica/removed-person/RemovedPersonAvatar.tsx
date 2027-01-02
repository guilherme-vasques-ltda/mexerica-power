import { UserRound } from 'lucide-react'

import { removedPersonName } from './removedPerson.ts'

/** The neutral face of a removed person: no photo, no initials, no colour of their own. */
export function RemovedPersonAvatar({ size, className }: { size: number; className: string }) {
  return (
    <div
      role="img"
      aria-label={removedPersonName()}
      data-testid="removed-person-avatar"
      className={`flex shrink-0 items-center justify-center bg-surface-hover text-tertiary ${className}`}
      style={{ width: size, height: size }}
    >
      <UserRound
        aria-hidden="true"
        strokeWidth={2}
        style={{ width: size * 0.6, height: size * 0.6 }}
      />
    </div>
  )
}
