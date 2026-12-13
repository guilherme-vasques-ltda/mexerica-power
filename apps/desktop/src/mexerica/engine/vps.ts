import type { RuntimeInstance } from '../../types/runtime.ts'

export function remoteEngine(row: RuntimeInstance) {
  return row.local?.engine?.vps === true || row.local?.engine?.box === true
}

export function availableRemoteEngine(row: RuntimeInstance, owner: string | null | undefined) {
  const local = row.local
  const engine = local?.engine

  if (
    !owner ||
    local?.ownerUserId !== owner ||
    local.shared ||
    local.signedIn !== true ||
    !local.online ||
    local.probeError
  )
    return false

  if (
    !engine ||
    (local.box
      ? local.box.provider !== 'instabox' ||
        local.box.mode !== 'isolated-v1' ||
        engine.box !== true ||
        engine.vps
      : engine.vps !== true || engine.box) ||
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
