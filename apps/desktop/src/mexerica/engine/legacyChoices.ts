import { agentTier } from '../../lib/agentName.ts'

import type { LocalEngine } from './contract'
import type { ThisComputer } from '../../lib/agentName'
import type { RuntimeInstance } from '../../types/runtime'
import type { ConnectAiLink } from '../connect-ai/links'

export function botConnectionOptions(
  rows: RuntimeInstance[],
  here: ThisComputer,
  links: ConnectAiLink[] | undefined,
  openCodeInstalled: boolean,
  offer: LocalEngine | null | undefined,
  saved?: string,
) {
  const legacy = new Map(
    links
      ?.filter(
        (link) =>
          here &&
          link.runtimeId === `local_${here.userId}_${here.deviceId}_opencode_${link.instanceId}`,
      )
      .map((link) => [link.runtimeId, link.instanceId]),
  )
  const primary = new Set(
    offer?.profiles.filter((row) => row.primary && row.ready).map((row) => row.runtimeId),
  )
  const source = saved ? legacy.get(saved) : undefined
  const approved = source
    ? offer?.profiles.find((row) => row.primary && row.ready && row.sourceInstanceId === source)
    : undefined
  const awaitingInventory =
    !links && here && saved?.startsWith(`local_${here.userId}_${here.deviceId}_opencode_`)

  return {
    primary,
    saved: source ? approved?.runtimeId : saved,
    waitingForLegacy: Boolean(awaitingInventory || (source && !approved)),
    rows: rows.filter(
      (row) =>
        row.provider !== 'opencode' ||
        agentTier(row, here) !== 'local' ||
        (openCodeInstalled && links !== undefined && !legacy.has(row.id)),
    ),
  }
}
