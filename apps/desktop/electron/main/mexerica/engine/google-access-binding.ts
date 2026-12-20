import { readBinding } from './bindings.ts'
import { engineProfile, scopeOf } from './profile.ts'

import type { KeyStore } from '../compatible-connection.ts'
import type { GoogleAccessContext } from '../google-access.ts'
import type { Identity } from './profile.ts'

type Options = {
  root: string
  keys: KeyStore
  identity: () => Identity | null
  catalog: () =>
    { profiles: readonly { instanceId: string; card: string; primary?: true }[] } | undefined
}

const googleBase = 'https://generativelanguage.googleapis.com/v1beta/openai'

export function directGoogleAccess({ root, keys, identity, catalog }: Options) {
  const profileIsGoogle = (id: string) =>
    catalog()?.profiles.some((row) => row.instanceId === id && row.card === 'google' && row.primary)

  return async ({ owner, server, guard }: GoogleAccessContext, id: string) => {
    const active = identity()

    if (active?.owner !== owner || active.server !== server || !profileIsGoogle(id)) return null
    const deviceScope = scopeOf(active)
    const profile = engineProfile(root, deviceScope, id)
    const binding = await readBinding(keys, profile.account).catch(() => null)

    guard()
    const current = identity()

    if (
      binding?.kind !== undefined ||
      binding?.protocol !== 'openai-chat' ||
      binding.baseUrl !== googleBase ||
      !current ||
      scopeOf(current) !== deviceScope ||
      !profileIsGoogle(id)
    )
      return null

    return { deviceScope, connectionRevision: binding.revision }
  }
}
