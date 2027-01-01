import { readBinding, unavailable } from './bindings.ts'
import { bindingChatVeto } from './chat-model.ts'
import {
  chooseVisibility,
  initialModels,
  observeModels,
  readModelVisibility,
  visibleModels,
  writeModelVisibility,
} from './model-visibility.ts'
import { engineProfile } from './profile.ts'
import { providerChecks } from './provider-checks.ts'

import type { KeyStore } from '../compatible-connection.ts'
import type { EngineCards } from './card.ts'
import type { Identity } from './profile.ts'
import type { ModelDiscovery } from './provider-checks.ts'

type ModelEdit = { showNew: boolean; visible: string[] }
export type ModelMenuAction = 'read' | 'refresh' | ModelEdit
export type ModelMenuRequest = {
  id: string
  signal: AbortSignal
  action: ModelMenuAction
  managedModels: () => Promise<string[]>
}
type Binding = Awaited<ReturnType<typeof readBinding>>

function preferences(folder: string, binding: Binding) {
  return readModelVisibility(folder, initialModels(binding))
}

export function advertisedModels(
  folder: string,
  binding: Binding,
  { owner, legacy, list }: { owner: string; legacy?: EngineCards; list?: boolean },
) {
  let models: string[]

  try {
    const veto = bindingChatVeto(binding, { cards: legacy }, owner)

    if (!list) return veto(binding.model) ? [] : undefined
    models =
      binding.kind === 'vault' ? [binding.model] : visibleModels(preferences(folder, binding))
    models = models.filter((id) => !veto(id))
  } catch {
    return []
  }

  return models.length === 1 && models[0] === binding.model ? undefined : models
}

/** The Mexerica AI routes the person hid, which every other engine on this computer leaves out. */
export function hiddenModels(folder: string, binding: Binding) {
  if (binding.kind !== 'managed') return
  const state = preferences(folder, binding)
  const visible = new Set(visibleModels(state))

  const hidden = state.available.filter((id) => !visible.has(id))

  return hidden.length ? hidden : undefined
}

export async function connectionModels({
  root,
  keys,
  scope,
  id,
  check,
  identity,
  legacy,
  signal,
  action,
  managedModels,
}: ModelMenuRequest & {
  root: string
  keys: KeyStore
  scope: string
  check: () => void
  identity: Identity
  legacy?: EngineCards
}) {
  const { folder, account } = engineProfile(root, scope, id)
  const binding = await readBinding(keys, account)

  check()
  if (binding.kind === 'vault') throw unavailable()
  const previous = preferences(folder, binding)
  let current = previous

  if (action === 'refresh') {
    const discover = async (): Promise<ModelDiscovery> => {
      if (binding.kind === 'managed') {
        const models = await managedModels()

        return models.length
          ? { status: 'ok', completeness: 'complete', models }
          : { status: 'unreached', completeness: 'unknown' }
      }
      const source = binding.kind === 'card' ? legacy?.resolve(identity.owner, binding) : binding
      const key = source && (typeof source.key === 'function' ? await source.key() : source.key)

      check()
      if (!source || !key) throw unavailable()

      return providerChecks(
        'discover',
        { baseUrl: source.baseUrl, protocol: source.protocol, apiKey: key },
        signal,
      )
    }
    const { status, completeness, models, kinds, details } = await discover()

    if (status !== 'ok' || !models || (completeness !== 'complete' && completeness !== 'partial'))
      throw unavailable()
    const candidates = models.filter((id) => details?.[id]?.supportsGenerateContent !== false)

    if (completeness === 'complete' || candidates.length)
      current = observeModels(previous, candidates, kinds, completeness)
  } else if (action !== 'read') {
    if (!action || !Array.isArray(action.visible)) throw unavailable()
    current = chooseVisibility(previous, action)
  }
  signal.throwIfAborted()
  check()
  if (current !== previous) writeModelVisibility(folder, current)
  const visible = new Set(visibleModels(current))

  return {
    showNew: current.showNew,
    models: current.available.map((id) => ({
      id,
      visible: visible.has(id),
      ...(current.kinds?.[id] ? { kind: current.kinds[id] } : {}),
    })),
  }
}
