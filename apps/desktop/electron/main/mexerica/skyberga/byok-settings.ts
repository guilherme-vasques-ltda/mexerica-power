// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'
import type { TokenStore } from '../../../auth/token-store.ts'
import { JEV_MODELS } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { DecisionConfig } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { TYPESAFE_KEY_ACCOUNT } from './decision-http.ts'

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
