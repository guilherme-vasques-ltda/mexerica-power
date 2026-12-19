// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'
import type { TokenStore } from '../../../auth/token-store.ts'
import { JEV_MODELS } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { DecisionConfig } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { liveAccounts } from '../../skyberga/live/live-provider.ts'
import { TYPESAFE_KEY_ACCOUNT } from './decision-http.ts'

/** Keychain items that belong to one app account on one server, never to the macOS profile. */
const ACCOUNT_ITEMS: ReadonlySet<string> = new Set([
  TYPESAFE_KEY_ACCOUNT,
  ...Object.values(liveAccounts),
])

/** The item name for this account and server (`api#userId`). Other items keep their name. */
export function scopedItemName(name: string, account: string) {
  return ACCOUNT_ITEMS.has(name)
    ? `${name}:${createHash('sha256').update(account).digest('hex')}`
    : name
}

export function scopedDecisionKeychain(store: TokenStore, account: () => string): TokenStore {
  const key = (name: string) => scopedItemName(name, account())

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
