import type { LocalEngine } from './contract'
import type { RuntimeInstance } from '../../types/runtime'

/** Only the two installations on the same device with this exact connection can be paired. */
export function otherEngine(
  active: RuntimeInstance,
  catalog: RuntimeInstance[],
  offer: LocalEngine,
  linked: boolean,
  model?: string,
) {
  const { local } = active

  if (!local?.online || local.box || local.shared || local.engine?.origin === undefined) return
  if (active.provider === 'mexerica-engine' && local.engine.origin === 'embedded') {
    const own = offer.profiles.find((p) => p.runtimeId === active.id)

    if (!own || own.sourceInstanceId !== local.engine.sourceInstanceId) return
    if (!own.sourceInstanceId) return { id: 'external', available: own.ready }
    const external = catalog.find(
      (row) =>
        row.provider === 'opencode' &&
        row.local?.ownerUserId === local.ownerUserId &&
        row.local.deviceId === local.deviceId &&
        (row.local.instanceId ?? 'default') === own.sourceInstanceId &&
        row.local.engine?.origin === 'external',
    )

    return {
      id: external?.id,
      version: external?.local?.engine?.version,
      available: Boolean(
        external?.local?.online && external.local.signedIn && external.status === 'active',
      ),
    }
  }
  if (
    active.provider === 'opencode' &&
    local.engine.origin === 'external' &&
    (linked || model?.startsWith('mexerica-ai/'))
  ) {
    return { id: 'embedded', version: offer.build, available: Boolean(local.signedIn) }
  }
}
