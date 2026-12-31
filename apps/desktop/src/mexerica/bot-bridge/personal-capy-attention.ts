import type { Captain, Front, Status } from './personal-capy-queries'

/** The last read of this data, when something tracks it (MEP-2672). */
export type CapyHealth = { lastSuccessAt?: number; failure?: string }

export type CaptainAttention =
  | { kind: 'no-access' | 'stale' | 'person' | 'crew' | 'working' }
  | { kind: 'crew-person'; count: number }
  | { kind: 'status'; status: Status }

const refusals = ['agent_unauthorized', 'bridge_session_required', 'unauthorized', 'forbidden']

/** Who has to act, never claiming more than the data says. */
export function captainAttention(
  captain: Pick<Captain, 'status' | 'needsYou' | 'crewNeedsYou'>,
  crew?: readonly Pick<Front, 'status' | 'needsYou'>[],
  health?: CapyHealth,
): CaptainAttention {
  if (health?.failure) return { kind: refusals.includes(health.failure) ? 'no-access' : 'stale' }
  if (captain.needsYou) return { kind: 'person' }
  const count = crew?.filter((front) => front.needsYou).length || captain.crewNeedsYou

  if (count) return { kind: 'crew-person', count }
  if (
    captain.needsYou === false &&
    crew?.some((front) => front.status === 'working' || front.status === 'waiting')
  )
    return { kind: 'crew' }
  if (captain.status === 'working') return { kind: 'working' }

  return { kind: 'status', status: captain.status }
}
