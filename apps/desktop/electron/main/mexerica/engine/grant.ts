import { PROVIDER_KEY_PATTERN } from '../compatible-connection.ts'

import { scopeOf } from './profile.ts'

import type { Identity } from './profile.ts'

export function managedPermission(credentials: unknown) {
  const value = (credentials as Record<string, unknown> | null)?.MEXERICA_AI_TOKEN

  return typeof value === 'string' && PROVIDER_KEY_PATTERN.test(value) ? value : null
}

// Main process only. Keep just the turn permission from the authenticated session metadata.
// A refresh belongs to the current turn only if the previous permission still matches.
export function managedTurn(
  identity: Identity,
  instanceId: string,
  conversation: string,
  metadata: Record<string, unknown>,
) {
  const scope = scopeOf(identity)
  const controller = new AbortController()
  let value = managedPermission(metadata['dev.openab/credentials'])
  let claimed = false

  const revoke = () => {
    value = null
    controller.abort()
  }

  return {
    revoke,
    refresh(expected: unknown, credentials: unknown) {
      if (!value || managedPermission(expected) !== value) return false
      value = managedPermission(credentials)
      if (!value) revoke()

      return Boolean(value)
    },
    claim(current: Identity | null, id: string, chat: string) {
      if (
        !value ||
        claimed ||
        scopeOf(current) !== scope ||
        instanceId !== id ||
        conversation !== chat
      )
        throw new Error('Mexerica AI is unavailable for this turn.')
      claimed = true

      return { signal: controller.signal, token: () => Promise.resolve(value) }
    },
  }
}

export type TurnPermission = ReturnType<typeof managedTurn>
