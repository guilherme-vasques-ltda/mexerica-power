// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'
import type { TokenStore } from '../../../auth/token-store.ts'
import type { DecisionConfig } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { liveAccounts } from '../../skyberga/live/live-provider.ts'
import { isDirectSource, jevKeyAccount, providerModel } from './decision-http.ts'
import { reuseFor, selectedOpenRouterModel } from './settings-wire.ts'
import type { MutableSettings, SkybergaSettingsPatch } from './settings-wire.ts'

/** Keychain items that belong to one app account on one server, never to the macOS profile. */
const ACCOUNT_ITEMS: ReadonlySet<string> = new Set([
  ...(['byok', 'openrouter', 'gemini', 'openai'] as const).map(jevKeyAccount),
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

export function ownDecision(
  settings: Pick<
    MutableSettings,
    'decision' | 'openrouterModel' | 'geminiReuseMexericaKey' | 'openaiReuseMexericaKey'
  >,
  enabled: boolean,
): DecisionConfig {
  const saved = settings.decision
  const source = saved.source === 'cloud' ? 'byok' : saved.source
  const model = providerModel(source, settings.openrouterModel ?? selectedOpenRouterModel(settings))

  return {
    source,
    model,
    consent:
      enabled &&
      saved.source === source &&
      (saved.model === model ||
        (saved.model === undefined && (isDirectSource(source) || source === 'openrouter'))) &&
      saved.consent &&
      !reuseFor(saved, settings),
    availability: enabled ? 'available' : 'offline',
  } as DecisionConfig
}

export function ownDecisionPatch(patch: SkybergaSettingsPatch, selected: () => DecisionConfig) {
  if (patch.consent === undefined) return patch

  return {
    ...patch,
    source: patch.source ?? selected().source,
    ...(patch.consent && { geminiReuseMexericaKey: false, openaiReuseMexericaKey: false }),
  }
}
