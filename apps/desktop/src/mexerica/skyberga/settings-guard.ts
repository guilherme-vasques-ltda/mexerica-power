// The settings side of the adapter: what main says about the settings is read again here, and
// consent is kept as main last confirmed it, so that no source is called from this page
// without it. See `preload-adapter.ts`.
import {
  isJevSource,
  isOpenRouterDecisionModel,
  keyPromptSource,
} from '../../../../../packages/skyberga/src/v1.3.ts'

import { validLivePatch } from './live-preferences.ts'
import { validQuickPatch } from './quick-preferences.ts'
import {
  readApp,
  readConnectionTest,
  readKeyPrompt,
  readSettings,
  reuseFields,
} from './settings-shape.ts'

import type { ConnectionTest, SkybergaSettingsBridge, SkybergaSettingsState } from './bridge.ts'

const UNKNOWN_SHAPE = 'Skyberga settings came in a shape this page does not know'
const UNKNOWN_SOURCE = 'Skyberga has no key window for that source'
const NEEDS_CONSENT = 'A key saved in Mexerica is asked for only with consent given'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const savedHere = new Set<(settings: SkybergaSettingsState) => void>()

/** Hears each settings change saved from this window, by any part of it. */
export function onSettingsSaved(listener: (settings: SkybergaSettingsState) => void) {
  savedHere.add(listener)

  return () => {
    savedHere.delete(listener)
  }
}

/** Whether a patch asks to start using a key Mexerica already holds. */
const asksReuse = (patch: unknown) =>
  isObject(patch) &&
  reuseFields.some((field) => Object.hasOwn(patch, field) && patch[field] !== false)

const whole = (state: SkybergaSettingsState) => state

const NO_CONSENT: ConnectionTest = { ok: false, reason: 'consent_required' }

export function guardSettings(settings: SkybergaSettingsBridge): SkybergaSettingsBridge {
  // The consent main last confirmed to this page. Unknown counts as not given.
  let consent = false
  // Requests for the settings sent so far, and the newest one whose answer was heard.
  let asked = 0
  let heard = 0
  // Every time consent was taken back or could not be confirmed. It only grows, so a call
  // that was out meanwhile can tell, even if consent has been given again since.
  let revocations = 0
  // Asked each time it matters: it may have been taken back while a call was out.
  const given = () => consent
  const revoke = () => {
    consent = false
    revocations += 1
  }

  /**
   * One request to main for the settings. Its answer counts only if nothing newer was heard,
   * and it gives consent back only if it is the answer to the newest request sent: while a
   * newer one is out, an older "yes" is not main's last word.
   */
  async function ask<T>(
    call: () => Promise<unknown>,
    read: (value: unknown) => T | null,
    stateOf: (answer: T) => SkybergaSettingsState,
  ): Promise<T> {
    const turn = ++asked
    let answer: T | null = null
    let failure: unknown = new TypeError(UNKNOWN_SHAPE)

    try {
      answer = read(await call())
    } catch (error) {
      failure = error
    }
    if (turn >= heard) {
      heard = turn
      // An answer that cannot be read, a call that failed or a plain "no" leave none standing.
      if (answer === null || !stateOf(answer).decision.consent) revoke()
      else if (turn === asked) consent = true
    }
    if (answer === null) throw failure

    return answer
  }

  return {
    ...(settings.onLiveChange ? { onLiveChange: settings.onLiveChange } : {}),
    ...(settings.chromePages ? { chromePages: settings.chromePages } : {}),
    load: () => ask(() => settings.load(), readSettings, whole),
    update: (patch) => {
      // Taking consent back counts from the click: no answer to an older request restores it.
      if (isObject(patch) && Object.hasOwn(patch, 'consent') && patch.consent !== true) revoke()
      // Using the key Mexerica holds is asked for only under consent main has confirmed, and
      // never in the same breath as taking consent back. Otherwise main is not asked at all.
      if (asksReuse(patch) && !given()) return Promise.reject(new TypeError(NEEDS_CONSENT))

      if (
        !isObject(patch) ||
        !validLivePatch(patch) ||
        !validQuickPatch(patch) ||
        (Object.hasOwn(patch, 'openrouterModel') &&
          !isOpenRouterDecisionModel(patch.openrouterModel))
      )
        return Promise.reject(new TypeError(UNKNOWN_SHAPE))

      return ask(() => settings.update(patch), readSettings, whole).then((saved) => {
        for (const listener of savedHere) listener(saved)

        return saved
      })
    },
    pickApp: async () => readApp(await settings.pickApp()),
    // Called with nothing for the TypeSafe key, as it always was, and with the one word that
    // names any other source: no value typed on this page can ride along to the key window.
    // Anything else is refused here and main is never asked.
    openKeyPrompt: (...args) => {
      const source = keyPromptSource(args)

      if (source === null) return Promise.reject(new TypeError(UNKNOWN_SOURCE))

      return ask(
        () => (source === 'byok' ? settings.openKeyPrompt() : settings.openKeyPrompt(source)),
        readKeyPrompt,
        (result) => result.settings,
      )
    },
    testConnection: async (source) => {
      if (!given()) return NO_CONSENT
      if (!isJevSource(source)) return { ok: false, reason: 'offline' }
      const since = revocations
      let verdict: ConnectionTest = { ok: false, reason: 'offline' }

      try {
        verdict = readConnectionTest(await settings.testConnection(source), source)
      } catch {
        // No answer from main is not a passed test.
      }

      // Consent taken back while the call was out, even if given again since: what comes back
      // was asked under a consent that no longer stands, and is not shown as a test.
      return given() && revocations === since ? verdict : NO_CONSENT
    },
  }
}
