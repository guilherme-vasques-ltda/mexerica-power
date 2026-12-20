import type { LocalEngine } from './contract'
import type { RuntimeInstance } from '../../types/runtime'

/** Only the two installations on the same device with this exact connection can be paired. */
export function otherEngine(
  active: RuntimeInstance,
  _catalog: RuntimeInstance[],
  offer: LocalEngine,
  linked: boolean,
  model?: string,
) {
  const { local } = active

  if (!local?.online || local.box || local.shared || local.engine?.origin === undefined) return
  if (
    active.provider === 'opencode' &&
    local.engine.origin === 'external' &&
    (linked || model?.startsWith('mexerica-ai/'))
  ) {
    return { id: 'embedded', version: offer.build, available: Boolean(local.signedIn) }
  }
}
