import type { Reason } from './personal-capy-failure'
import type { CapyHealth } from './personal-capy-health'
import type { Captain, Front, Status } from './personal-capy-queries'

export type CaptainAttention =
  | { kind: 'no-access' | 'stale' | 'person' | 'crew' | 'working' }
  | { kind: 'crew-person'; count: number }
  | { kind: 'status'; status: Status }

// The other reasons mean the access itself is gone.
const passing: Reason[] = ['rate_limited', 'unreachable', 'server_unreachable']

/** Who has to act, never claiming more than the data says. */
export function captainAttention(
  captain: Pick<Captain, 'status' | 'needsYou' | 'crewNeedsYou'>,
  crew?: readonly Pick<Front, 'status' | 'needsYou'>[],
  health?: CapyHealth,
): CaptainAttention {
  const { failure, failed } = health ?? {}

  if (failure && !passing.includes(failure)) return { kind: 'no-access' }
  if (failure || failed) return { kind: 'stale' }
  if (captain.needsYou) return { kind: 'person' }
  // Capy's number wins: the list may be partial, and only fills the rows.
  const count = captain.crewNeedsYou ?? crew?.filter((front) => front.needsYou).length

  if (count) return { kind: 'crew-person', count }
  if (
    captain.needsYou === false &&
    crew?.some((front) => front.status === 'working' || front.status === 'waiting')
  )
    return { kind: 'crew' }
  if (captain.status === 'working') return { kind: 'working' }

  return { kind: 'status', status: captain.status }
}
