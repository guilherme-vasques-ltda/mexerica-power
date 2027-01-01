import { ENGINE } from '@/mexerica/engine/report'

import { listOwnKeyRuntimes } from './pi-keys'

import type { ReplyPick } from './preferences'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'

export type ReplyAi = 'ready' | 'unsupported' | 'missing'

/** A key the person connected, never a teammate's, a managed profile or a subscription. */
export const ownKey = ({ local, provider }: LocalRuntimeInstance, userId: string) =>
  (provider === ENGINE || provider === 'pi') &&
  local.ownerUserId === userId &&
  !local.shared &&
  local.engine?.kind === 'card'

/** The computer reported this key and it works there. */
export const keyReady = ({ local }: LocalRuntimeInstance) =>
  !local.engine?.profileMissing && local.signedIn !== false

export const eligible = (instance: LocalRuntimeInstance, userId: string) =>
  ownKey(instance, userId) && keyReady(instance)

/** An empty advertised list explicitly hides all chat models, including the default. */
export function names(instance: LocalRuntimeInstance, decisions = false) {
  const engine = instance.local.engine

  if (decisions) return new Set(engine?.decisionModels)
  const visible = new Set(engine?.models ?? (engine?.model ? [engine.model] : []))

  for (const model of engine?.decisionModels ?? []) visible.delete(model)

  return visible
}

export function resolveModel(instances: LocalRuntimeInstance[], pick: ReplyPick, decision = false) {
  const instance = instances.find((one) => one.id === pick.runtimeId)

  if (!instance?.local.online) return
  const native = decision && names(instance, true).has(pick.model)

  if (native || names(instance).has(pick.model)) return { instance, model: pick.model, native }
}

function options(instance: LocalRuntimeInstance, quickOnDevice?: Set<string>) {
  const { agentLabel, deviceLabel, deviceId } = instance.local
  const label = [agentLabel, deviceLabel].filter(Boolean).join(' · ') || instance.label

  return Array.from(names(instance, Boolean(quickOnDevice))).flatMap((model) => {
    // Quick decisions belongs to this account on the device, not to each of its chat profiles.
    if (quickOnDevice && model.startsWith('Skyberga · ')) {
      if (quickOnDevice.has(deviceId)) return []
      quickOnDevice.add(deviceId)

      return [
        { runtimeId: instance.id, model, label: [deviceLabel, model].filter(Boolean).join(' · ') },
      ]
    }

    const name = instance.local.engine?.modelNames?.[model] ?? model

    return [{ runtimeId: instance.id, model, label: [label, name].filter(Boolean).join(' · ') }]
  })
}

export async function replyCatalog(
  teamId: string,
  userId: string,
  list: typeof listOwnKeyRuntimes = listOwnKeyRuntimes,
) {
  const connected = (await list(teamId, userId)).filter(
    ({ local }) => local.ownerUserId === userId && !local.shared && local.signedIn !== false,
  )
  const usable = connected.filter((one) => eligible(one, userId))
  const models = usable.flatMap((instance) => options(instance))
  const quickOnDevice = new Set<string>()
  const decisionModels = usable.flatMap((instance) => options(instance, quickOnDevice))
  const ai: ReplyAi = models.length ? 'ready' : connected.length ? 'unsupported' : 'missing'

  return { ai, models, ...(decisionModels.length ? { decisionModels } : {}) }
}
