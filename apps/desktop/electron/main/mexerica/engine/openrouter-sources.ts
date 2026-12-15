// The Mexerica Engine profiles that spend an OpenRouter key, for the OpenRouter usage sampler
// (MEP-794): a key of their own, or the one an OpenCode connection lends them. Managed and
// Vault profiles never; nothing here asks for a turn grant or starts a turn.

import { isOpenRouterUrl } from '../openrouter-usage.ts'

import { readBinding } from './bindings.ts'
import { engineProfile, scopeOf } from './profile.ts'

import type { LocalEngine } from '../../../../src/mexerica/engine/contract'
import type { KeyStore } from '../compatible-connection.ts'
import type { OpenRouterSource } from '../openrouter-usage-sampler.ts'
import type { EngineCards } from './card.ts'
import type { Identity } from './profile.ts'

export async function engineOpenRouterSources({
  state,
  identity,
  revision,
  root,
  keys,
  cards,
}: {
  state: LocalEngine | undefined
  identity: () => Identity | null
  revision: (profile: LocalEngine['profiles'][number]) => string | undefined
  root: string
  keys: KeyStore
  cards?: EngineCards
}): Promise<OpenRouterSource[]> {
  const session = identity()

  if (!state || !session) return []
  const scope = scopeOf(session)
  // Another owner signed in meanwhile: their profiles are not this pass's to read.
  const same = () => {
    try {
      return scopeOf(identity()) === scope
    } catch {
      return false
    }
  }
  const sources: OpenRouterSource[] = []

  for (const row of state.profiles) {
    if (!row.ready || row.kind !== 'card') continue
    try {
      const { account } = engineProfile(root, scope, row.instanceId)
      const binding = await readBinding(keys, account)

      if (!same()) return []
      if (binding.revision !== revision(row) || binding.model !== row.model) continue
      const currentKey = (key: () => Promise<string | null>) => async () => {
        if (!same()) return null
        const value = await key()
        const current = await readBinding(keys, account)

        return same() && current.revision === binding.revision ? value : null
      }

      if (!binding.kind && isOpenRouterUrl(binding.baseUrl)) {
        const { key } = binding

        sources.push({
          provider: 'mexerica-engine',
          instanceId: row.instanceId,
          key: currentKey(() => Promise.resolve(key)),
        })
      } else if (
        binding.kind === 'card' &&
        cards &&
        binding.sourceInstanceId === row.sourceInstanceId
      ) {
        const borrowed = cards.resolve(session.owner, binding)

        if (isOpenRouterUrl(borrowed.baseUrl))
          sources.push({
            provider: 'mexerica-engine',
            instanceId: row.instanceId,
            key: currentKey(borrowed.key),
          })
      }
    } catch {
      // A profile that cannot be read shows no figure; it is never repaired from here.
    }
  }

  return sources
}
