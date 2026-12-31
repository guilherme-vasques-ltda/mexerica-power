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
  const reads = (wanted ? [health, crewHealth] : [health]).map((read) => ({
    read,
    kind: captainAttention({ status: 'idle' }, undefined, read).kind,
  }))
  const lost = reads.some(({ kind }) => kind === 'no-access')
  const attention = captain && !lost ? captainAttention(captain, items) : undefined
  const headline =
    attention?.kind === 'crew' ? t('Its jobs are still open') : attention && needsYouText(attention)
  const count = captain?.crewNeedsYou ?? 0
  const needy =
    attention && captain?.crewNeedsYou !== 0 ? (items?.filter((front) => front.needsYou) ?? []) : []
  const stale = reads.find(({ kind }) => kind === 'stale')

  return {
    attention,
    headline,
    needy,
    /** The list arrived, or failed, with fewer rows than Capy's number. */
    missing: Boolean(attention) && wanted && !crew.isPending && count > needy.length,
    stale: headline && stale ? rowMark(headline, stale.read) : undefined,
    needed: attention?.kind === 'person' || attention?.kind === 'crew-person',
  }
}
