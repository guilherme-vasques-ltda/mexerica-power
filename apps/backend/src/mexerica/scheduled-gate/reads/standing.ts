// Mexerica (MEP-1574, slice 7): whether a reads gate may still do what it is about to do. Read from
// what is stored now, never from what the run started with: the Trigger is still on, the consent is
// the one the run was made under and was not taken back, the owner is still in the team, and the
// Trigger still wakes a conversation that only its owner can read.
import { consentStampOf, readsConfigHash } from './state'

import type { ReadsDeps } from './runner'
import type { LiveSource } from './source'
import type { ReadsGate, ReadsReason } from './types'

export type Standing = { live: LiveSource } | { reason: ReadsReason }

export async function standingOf(
  deps: Pick<ReadsDeps, 'loadSource' | 'isMember' | 'destinationPrivate'>,
  sourceId: string,
  expected: { consent: string; ownerUserId?: string; gate?: Pick<ReadsGate, 'steps' | 'combine'> },
): Promise<Standing> {
  const live = await deps.loadSource({ source: 'trigger', sourceId })

  if (!live || (expected.ownerUserId && live.userId !== expected.ownerUserId))
    return { reason: 'source_inactive' }
  if (live.gate.ownerConsent?.revokedAt) return { reason: 'owner_consent_revoked' }
  if (live.gate.ownerConsent?.approvedBy !== live.userId) return { reason: 'owner_consent_missing' }
  if (
    consentStampOf(live.gate) !== expected.consent ||
    (expected.gate && readsConfigHash(live.gate) !== readsConfigHash(expected.gate))
  )
    return { reason: 'source_inactive' }
  if (!(await deps.isMember(live.userId, live.teamId))) return { reason: 'team_missing' }
  if (!(await deps.destinationPrivate(live))) return { reason: 'destination_shared' }

  return { live }
}
