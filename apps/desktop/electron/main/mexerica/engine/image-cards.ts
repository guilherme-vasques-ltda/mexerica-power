import { readBinding } from './bindings.ts'

import type { EngineHost } from './host.ts'
import type { Profile } from '../../../../src/mexerica/engine/contract'
import type { KeyStore } from '../compatible-connection.ts'
import type { ImageConnection } from '../image-connections.ts'

// Retain only the selection and its revision. Read the current credential inside the host.
export function imageCard(
  host: EngineHost,
  keys: KeyStore,
  account: string,
  profile: Profile,
  check: () => void,
  selection: Pick<ImageConnection, 'revision' | 'type' | 'baseUrl' | 'models'>,
): ImageConnection {
  return {
    ...selection,
    engineInstanceId: profile.instanceId,
    name: profile.label,
    sourceInstanceId: profile.sourceInstanceId,
    async readKey() {
      try {
        check()
        const runtime = await host.runtime(profile.instanceId)
        const binding = await readBinding(keys, account)

        check()
        runtime.check()
        if (
          binding.kind ||
          binding.revision !== selection.revision ||
          runtime.revision !== selection.revision ||
          binding.protocol !== selection.type ||
          binding.baseUrl !== selection.baseUrl ||
          binding.model !== profile.model
        )
          return null

        return binding.key
      } catch {
        return null
      }
    },
  }
}

export function connectedImage(
  binding: Awaited<ReturnType<typeof readBinding>>,
  host: EngineHost,
  keys: KeyStore,
  account: string,
  profile: Profile,
  check: () => void,
) {
  if (!profile.primary || binding.kind) return
  const { revision, protocol, baseUrl, model, models } = binding

  return imageCard(host, keys, account, profile, check, {
    revision,
    type: protocol,
    baseUrl,
    models: models ?? [model],
  })
}
