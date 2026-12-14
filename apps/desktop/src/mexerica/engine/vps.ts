import type { RuntimeInstance } from '../../types/runtime.ts'

/** Only an explicitly advertised personal server can be chosen from another computer. */
export function availableVps(row: RuntimeInstance, owner: string | null | undefined) {
  const local = row.local
  const engine = local?.engine

  if (
    !owner ||
    local?.ownerUserId !== owner ||
    local.box ||
    local.shared ||
    local.signedIn !== true ||
    !local.online ||
    local.probeError
  )
    return false

  if (
    engine?.vps !== true ||
    engine.origin !== 'embedded' ||
    engine.sourceInstanceId ||
    engine.profileMissing ||
    !engine.model ||
    !engine.kind
  )
    return false

  return (
    row.kind === 'local' &&
    row.status === 'active' &&
    !row.notReady &&
    !row.deletion &&
    row.provider === 'mexerica-engine' &&
    Boolean(local.instanceId) &&
    row.id === `local_${owner}_${local.deviceId}_mexerica-engine_${local.instanceId}`
  )
}
