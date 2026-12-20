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

import type { EngineCards } from './card.ts'
import type { ModelKinds } from './model-visibility.ts'
import type { Identity } from './profile.ts'
import type { KeyStore } from '../compatible-connection.ts'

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
    const discover = async (): Promise<{ models?: string[]; kinds?: ModelKinds }> => {
      if (binding.kind === 'managed') return { models: await managedModels() }
      const source = binding.kind === 'card' ? legacy?.resolve(identity.owner, binding) : binding
      const key = source && (typeof source.key === 'function' ? await source.key() : source.key)

      check()
      if (!source || !key) throw unavailable()

      return providerChecks(
        'list',
        { baseUrl: source.baseUrl, protocol: source.protocol, apiKey: key },
        signal,
      )
    }
    const { models, kinds } = await discover()

    if (!models?.length) throw unavailable()
    current = observeModels(previous, models, kinds)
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
