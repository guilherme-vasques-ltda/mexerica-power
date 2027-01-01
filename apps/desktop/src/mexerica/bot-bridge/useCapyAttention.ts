import { t } from '../../i18n'

import { captainAttention } from './personal-capy-attention'
import { useCapyHealth } from './personal-capy-health'
import { needsYouText, rowMark } from './personal-capy-needs-you'
import { useCapy } from './personal-capy-queries'

import type { CapyTarget } from '../../../shared/mexerica/personal-capy-contract'
import type { CapyHealth } from './personal-capy-health'
import type { Captain, Front, Scope } from './personal-capy-queries'

/** What the conversation says about who has to act, from what was last read. */
export function useCapyAttention(
  scope: Scope,
  target: CapyTarget,
  captain: Captain | undefined,
  health: CapyHealth,
) {
  // The crew is only read when the answer can depend on it.
  const wanted = Boolean(
    captain &&
    ((captain.crewNeedsYou ?? 0) > 0 ||
      (captain.status === 'waiting' && captain.needsYou === false)),
  )
  const op = { kind: 'capy-crew', ...target } as const
  const crew = useCapy<{ items: Front[] }>(scope, op, wanted)
  const crewHealth = useCapyHealth(scope, op)
  const items = wanted && crew.isSuccess ? crew.data.items : undefined
  // Only the history speaks for the Captain's own request; a jobs read touches the rows,
  // unless it says the whole connection is gone.
  const kindOf = (read: CapyHealth) => captainAttention({ status: 'idle' }, undefined, read).kind
  const jobs = wanted ? kindOf(crewHealth) : undefined
  const lost =
    kindOf(health) === 'no-access' ||
    (wanted &&
      (crewHealth.failure === 'key_refused' || crewHealth.failure === 'connection_changed'))
  const attention = captain && !lost ? captainAttention(captain, items) : undefined
  const headline =
    attention?.kind === 'crew' ? t('Its jobs are still open') : attention && needsYouText(attention)
  const count = captain?.crewNeedsYou ?? 0
  const needy =
    attention && captain?.crewNeedsYou !== 0 ? (items?.filter((front) => front.needsYou) ?? []) : []
  const stale = headline && kindOf(health) === 'stale' ? rowMark(headline, health) : undefined
  // Rows kept from before a failed jobs read say since when, without speaking for the headline.
  const jobsShown = needy.length > 0 || attention?.kind === 'crew'
  const old = headline && jobs === 'stale' && jobsShown ? rowMark(headline, crewHealth) : undefined

  return {
    attention,
    headline,
    needy,
    /** The list arrived, or failed, with fewer rows than Capy's number. */
    missing: Boolean(attention) && wanted && !crew.isPending && count > needy.length,
    stale,
    note: (stale ?? old)?.hint,
    needed: attention?.kind === 'person' || attention?.kind === 'crew-person',
  }
}
