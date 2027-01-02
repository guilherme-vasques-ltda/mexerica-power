/**
 * Marks a message that wakes Berga with background news (MEP-2768), so the app can fold it. `quiet`
 * may end without an answer; `tell` must be told. Written only by the server.
 */
import type { StoredStep } from './dispatch-store'

export type BergaWake = 'quiet' | 'tell'

/** Only a late step that ended well may pass unsaid; anything else is news. */
export function mayEndQuiet(step: Pick<StoredStep, 'status' | 'outcome'> | undefined): boolean {
  return step?.status === 'done' && (!step.outcome || step.outcome.kind === 'done')
}

/** The mark as a stored message keeps it: only on Berga's own wake. */
export function keptBergaWake(metadata: {
  source?: unknown
  sender?: { id?: unknown }
  bergaWake?: unknown
}): { bergaWake?: BergaWake } {
  const { source, sender, bergaWake } = metadata

  return source === 'agent.resource' &&
    sender?.id === 'berga' &&
    (bergaWake === 'quiet' || bergaWake === 'tell')
    ? { bergaWake }
    : {}
}
