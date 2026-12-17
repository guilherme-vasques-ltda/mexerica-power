// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'
import type { TokenStore } from '../../../auth/token-store.ts'
import { JEV_MODELS } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { DecisionConfig } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { TYPESAFE_KEY_ACCOUNT } from './decision-http.ts'
import type { ConnectionTest } from './settings-wire.ts'

type KeyActions = {
  keychain: TokenStore
  current: () => boolean
  choose: (ending: string) => Promise<'cancel' | 'replace' | 'remove'>
  prompt: () => Promise<string | null>
  probe: (key: string) => Promise<ConnectionTest>
  confirm: (ending: string) => Promise<boolean>
  failed: () => Promise<void>
  revoke: () => Promise<void>
}

function ending(key: string) {
  return key.length >= 8 ? `•••• ${key.slice(-4)}` : '••••'
}

export async function manageDecisionKey(actions: KeyActions): Promise<boolean> {
  if (!actions.current()) return false
  const existing = await actions.keychain.get(TYPESAFE_KEY_ACCOUNT)

  if (!actions.current()) return false
  if (existing) {
    const choice = await actions.choose(ending(existing))

    if (!actions.current() || choice === 'cancel') return false
    if (choice === 'remove') {
      await actions.revoke()
      if (!actions.current()) return false
      await actions.keychain.delete(TYPESAFE_KEY_ACCOUNT)

      return true
    }
  }
  const candidate = await actions.prompt()

  if (!candidate || !/^[\x21-\x7e]{1,2048}$/.test(candidate) || !actions.current()) return false
  const verdict = await actions.probe(candidate)

  if (!actions.current()) return false
  if (!verdict.ok || verdict.model !== JEV_MODELS.byok) {
    await actions.failed()

    return false
  }
  if (!(await actions.confirm(ending(candidate))) || !actions.current()) return false
  await actions.revoke()
  if (!actions.current()) return false
  await actions.keychain.set(TYPESAFE_KEY_ACCOUNT, candidate)

  return true
}

export function scopedDecisionKeychain(store: TokenStore, account: () => string): TokenStore {
  const key = (name: string) =>
    name === TYPESAFE_KEY_ACCOUNT
      ? `${name}:${createHash('sha256').update(account()).digest('hex')}`
      : name

  return {
    get: (name) => store.get(key(name)),
    set: (name, value) => store.set(key(name), value),
    delete: (name) => store.delete(key(name)),
  }
}

export function ownDecision(saved: DecisionConfig, enabled: boolean): DecisionConfig {
  return {
    source: 'byok',
    model: JEV_MODELS.byok,
    consent: enabled && saved.source === 'byok' && saved.model === JEV_MODELS.byok && saved.consent,
    availability: enabled ? 'available' : 'offline',
  }
}
