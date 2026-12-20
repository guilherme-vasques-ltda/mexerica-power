// Skyberga settings kept in memory, for demos and tests. The real ones live in main, and the
// keys in the Keychain. This stand-in never sees a key: its key window only says whether the
// person saved one, and for which source.
import { JEV_MODELS, keyPromptSource } from '../../../../../packages/skyberga/src/v1.3.ts'

import { sourceKeyMissing } from './jev-view.ts'
import {
  asksAnyQuickEnable,
  asksChildQuickEnable,
  DEFAULT_QUICK_SETTINGS,
  validQuickPatch,
} from './quick-preferences.ts'
import { DEFAULT_SHORTCUTS } from './shortcut-rules.ts'

import type {
  ConnectionTest,
  JevKeySource,
  JevSource,
  ProtectedApp,
  SkybergaSettingsBridge,
  SkybergaSettingsPatch,
  SkybergaSettingsState,
} from './bridge.ts'

/** Sample names only. The list that counts ships with Mexerica and is enforced in main. */
export const SAMPLE_MANDATORY_APPS: readonly ProtectedApp[] = [
  { bundleId: 'com.apple.Passwords', name: 'Senhas' },
  { bundleId: 'com.apple.keychainaccess', name: 'Acesso às Chaves' },
  { bundleId: 'com.apple.systempreferences', name: 'Ajustes do Sistema' },
  { bundleId: 'com.1password.1password', name: '1Password' },
  { bundleId: 'com.bitwarden.desktop', name: 'Bitwarden' },
  { bundleId: 'com.apple.Terminal', name: 'Terminal' },
  { bundleId: 'com.apple.wallet', name: 'Carteira' },
  { bundleId: 'com.apple.FaceTime', name: 'FaceTime' },
]

export const DEFAULT_SETTINGS: SkybergaSettingsState = {
  enabled: false,
  allowAct: false,
  listenWhilePointing: true,
  shortcuts: { ...DEFAULT_SHORTCUTS },
  mandatoryApps: SAMPLE_MANDATORY_APPS,
  userApps: [],
  // Consent starts off: nothing is sent to either source until the person allows it.
  decision: { source: 'cloud', consent: false, availability: 'available' },
  keySaved: false,
  // `openrouterKeySaved` is left out, as a main with no OpenRouter key may leave it: absent
  // reads as no key saved.
  cloudSpend: null,
}

function decisionOf(
  state: SkybergaSettingsState,
  patch: SkybergaSettingsPatch,
): SkybergaSettingsState['decision'] {
  const consent = patch.consent ?? state.decision.consent
  const source = patch.source ?? state.decision.source

  if (source === 'cloud') return { source, consent, availability: 'available' }
  // Choosing an own source without its key is a state of its own. No other source steps in,
  // and the key of one is never taken for the key of the other.
  const availability = sourceKeyMissing(state, source) ? 'missing_key' : 'available'
  const decision = { consent, availability } as const

  // The sources with a model of their own say which, as main does.
  if (source === 'byok') return { source, ...decision }
  if (source === 'openrouter')
    return { source, model: state.openrouterModel ?? JEV_MODELS.openrouter, ...decision }
  if (source === 'gemini') return { source, model: JEV_MODELS.gemini, ...decision }

  return { source, model: JEV_MODELS.openai, ...decision }
}

/** The field each key window sets when the person saves a key in it. */
const SAVED = {
  byok: 'keySaved',
  openrouter: 'openrouterKeySaved',
  gemini: 'geminiKeySaved',
  openai: 'openaiKeySaved',
} as const

export type MemorySettingsOptions = {
  /** What the app picker answers. Default: the person cancelled. */
  pickApp?: () => Promise<ProtectedApp | null>
  /** How main's key window for that source ends. Default: the person saved a key. */
  keyPrompt?: (source: JevKeySource) => Promise<'saved' | 'cancelled'>
  /** What a connection test answers, once consent allows a call. Default: it works. */
  testConnection?: (source: JevSource) => Promise<ConnectionTest>
}

export function createMemorySettingsBridge(
  initial: Partial<SkybergaSettingsState> = {},
  options: MemorySettingsOptions = {},
): SkybergaSettingsBridge & { current: () => SkybergaSettingsState } {
  let state: SkybergaSettingsState = { ...DEFAULT_SETTINGS, ...initial }

  return {
    current: () => state,
    load: () => Promise.resolve(state),
    update(patch) {
      const {
        shortcuts,
        quick,
        source: _source,
        consent: _consent,
        liveConsentFor: _expected,
        ...plain
      } = patch
      const mandatory = new Set(state.mandatoryApps.map((app) => app.bundleId))

      if (!validQuickPatch(patch)) return Promise.reject(new TypeError('Invalid Quick settings'))
      const nextEnabled = plain.enabled ?? state.enabled
      const prevQuick = state.quick ?? { ...DEFAULT_QUICK_SETTINGS }
      const nextQuickEnabled = quick?.enabled ?? prevQuick.enabled

      if (quick && !nextEnabled && asksAnyQuickEnable(quick))
        return Promise.reject(new TypeError('Skyberga is disabled'))
      if (quick && !nextQuickEnabled && asksChildQuickEnable(quick))
        return Promise.reject(new TypeError('Skyberga Quick is disabled'))
      // As in main: Mexerica's key is asked for only with consent given.
      const asks = plain.geminiReuseMexericaKey === true || plain.openaiReuseMexericaKey === true

      if (asks && !(patch.consent ?? state.decision.consent))
        return Promise.reject(new TypeError('Consent is needed to use a key saved in Mexerica'))
      // As in main: Live is allowed only for a config that exists, and a new config starts
      // without permission, whatever the old one had.
      const chosen = plain.liveConfig ?? state.liveConfig ?? null

      if (plain.liveConsent === true && (chosen === null || plain.liveConfig !== undefined))
        return Promise.reject(new TypeError('Live is allowed for a config already chosen'))
      if (plain.liveConfig !== undefined || plain.enabled === false) plain.liveConsent = false
      state = {
        ...state,
        ...plain,
        // The person's list only adds: an app that is always protected is never repeated in it.
        userApps: (plain.userApps ?? state.userApps).filter((app) => !mandatory.has(app.bundleId)),
        shortcuts: { ...state.shortcuts, ...shortcuts },
        ...(quick || state.quick ? { quick: { ...prevQuick, ...quick } } : {}),
      }
      // Read after the rest was applied: the key in use may have just changed.
      state = { ...state, decision: decisionOf(state, patch) }

      return Promise.resolve(state)
    },
    pickApp: options.pickApp ?? (() => Promise.resolve(null)),
    async openKeyPrompt(...args) {
      const source = keyPromptSource(args)

      if (source === null) throw new TypeError('No key window for that source')
      // The window is main's, and so is the key. Only the fact that one was saved comes back,
      // for the source the window was opened for and no other.
      const saved = (await (options.keyPrompt?.(source) ?? Promise.resolve('saved'))) === 'saved'

      if (saved) state = { ...state, [SAVED[source]]: true }
      state = { ...state, decision: decisionOf(state, {}) }

      return { saved, settings: state }
    },
    testConnection(source) {
      // As in main: no source is called without consent, whoever asks.
      if (!state.decision.consent) return Promise.resolve({ ok: false, reason: 'consent_required' })
      if (options.testConnection) return options.testConnection(source)
      if (sourceKeyMissing(state, source))
        return Promise.resolve({ ok: false, reason: 'missing_key' })

      return Promise.resolve({ ok: true, latencyMs: 0 })
    },
  }
}
