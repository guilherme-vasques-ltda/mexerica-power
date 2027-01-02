import { agentTier, usable } from '../../lib/agentName'

import type { LocalEngine } from './contract'
import type { ThisComputer } from '../../lib/agentName'
import type { RuntimeInstance } from '../../types/runtime'

export function sameProviderProfiles(
  active: RuntimeInstance,
  catalog: RuntimeInstance[],
  offer: LocalEngine | null | undefined,
  here: ThisComputer,
) {
  if (!offer?.canSwitchProfiles || !here || !liveProfile(active, here)) return []
  const current = offer.profiles.find(
    (row) => row.runtimeId === active.id && row.primary && row.ready,
  )

  if (!current || current.kind !== 'card' || current.sourceInstanceId) return []
  const choices = new Map(
    offer.profiles
      .filter(
        (row) => row.card === current.card && row.primary && row.ready && !row.sourceInstanceId,
      )
      .map((row) => [row.runtimeId, row]),
  )

  return catalog
    .filter((row) => choices.has(row.id) && liveProfile(row, here))
    .map((row) => ({ value: row.id, label: choices.get(row.id)?.label ?? row.label }))
}

function liveProfile(row: RuntimeInstance, here: ThisComputer) {
  return (
    row.provider === 'mexerica-engine' &&
    !row.deletion &&
    agentTier(row, here) === 'local' &&
    usable(row) &&
    row.local?.online === true &&
    row.local.signedIn === true &&
    !row.local.shared &&
    !row.local.box &&
    !row.local.probeError &&
    row.local.engine?.origin === 'embedded' &&
    !row.local.engine.vps &&
    !row.local.engine.profileMissing
  )
}
