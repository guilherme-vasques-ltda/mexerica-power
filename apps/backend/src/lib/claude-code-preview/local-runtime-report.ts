// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { engineBoxPresence, engineBoxTunnel } from '@/mexerica/engine/box-tunnel'
import { ENGINE } from '@/mexerica/engine/report'

import { cliSignedIn } from './local-agent-access'
import { reportedLocalAgent } from './local-runtime-catalog'

import type { LocalStatusDeps } from './local-agent-access'
import type { LocalRuntimeCatalogDeps } from './local-runtime-catalog'
import type { RuntimeModelCatalog } from './runtime-models'
import type { PreviewRuntimeStatus } from './runtime-status'
import type { LocalAgentRef } from '@/lib/agent/devices/local-runtime/address'

type ReportDeps = Pick<LocalRuntimeCatalogDeps, 'getPresence' | 'getEnginePresence'> & {
  getAgentDevice?: typeof getAgentDevice
}
const presenceDeps: ReportDeps = {
  getPresence: (userId, deviceId) => runtimePresenceStore().get(userId, deviceId),
  getAgentDevice,
}

async function presenceFor(ref: LocalAgentRef, deps: ReportDeps) {
  if (ref.provider === ENGINE && deps.getAgentDevice) {
    const device = await deps.getAgentDevice(ref.userId, ref.deviceId)

    if (!device) return null
    if (device.box) {
      const host = engineBoxTunnel(device)

      return host ? (deps.getEnginePresence ?? engineBoxPresence)(host) : null
    }
  }

  return deps.getPresence(ref.userId, ref.deviceId)
}

/** The computer reports its agent's models when it connects, so none need a conversation first. */
export async function localRuntimeModels(
  runtimeId: string,
  model: string | undefined,
  deps: ReportDeps = presenceDeps,
): Promise<RuntimeModelCatalog> {
  const ref = parseLocalRuntimeId(runtimeId)
  const agent = ref ? reportedLocalAgent((await presenceFor(ref, deps))?.status, ref) : undefined
  const catalog = agent?.models?.failed ? undefined : agent?.models
  const missing = agent?.models?.failed ? 'undiscovered' : 'unreported'

  if (!catalog)
    return { models: [], reason: agent?.cli.loggedIn === false ? 'signed-out' : missing }
  const modelId = model && model !== 'default' ? model : catalog.defaultModel
  // A controls-only report names no model: its entry answers a caller asking for none.
  const split = catalog.controlsOnly && (!model || model === 'default')
  const controls = catalog.controls[modelId] ?? (split ? catalog.controls.default : undefined)

  if (!controls) return { models: catalog.models }

  return { models: catalog.models, controls: { ...(modelId ? { modelId } : {}), ...controls } }
}

/** A local runtime's status comes from its computer's tunnel, not a probe. */
export async function localRuntimeStatus(
  runtimeId: string,
  deps: ReportDeps & LocalStatusDeps = presenceDeps,
): Promise<PreviewRuntimeStatus> {
  const ref = parseLocalRuntimeId(runtimeId)
  const presence = ref ? await presenceFor(ref, deps) : null
  const agent = ref ? reportedLocalAgent(presence?.status, ref) : undefined
  const online = agent !== undefined
  const signedIn = ref ? await cliSignedIn(ref, agent?.cli.loggedIn, deps) : undefined

  return {
    configured: true,
    selected: true,
    connected: online,
    online,
    attachedConversations: null,
    busyConversations: null,
    ...(agent?.version ? { runtimeAdapterVersion: agent.version } : {}),
    ...(typeof signedIn === 'boolean' ? { authenticated: signedIn } : {}),
    ...(signedIn && agent?.cli.apiKey ? { apiKey: true as const } : {}),
  }
}
