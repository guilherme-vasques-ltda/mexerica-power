// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { isPlanningPreference } from '../../../../../../packages/skyberga/src/planning-ai.ts'
import {
  asksAnyQuickEnable,
  asksChildQuickEnable,
  canEnableReuse,
  DEFAULT_QUICK_SETTINGS,
  isSettingsPatch,
  isSettingsState,
  selectedOpenRouterModel,
  keyStatusFields,
  reuseFields,
  liveKeyFields,
  sameLiveConfig,
} from './settings-wire.ts'
import { JEV_MODELS, SKYBERGA_MODES } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { JevKeyStatus, SessionMode } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { MutableSettings, SkybergaSettingsPatch } from './settings-wire.ts'

const defaults = (): MutableSettings => ({
  enabled: true,
  openrouterModel: JEV_MODELS.openrouter,
  liveConfig: null,
  liveConsent: false,
  allowAct: true,
  listenWhilePointing: true,
  userApps: [],
  shortcuts: { pointAndAsk: 'ctrl+shift', focusHud: 'ctrl+shift+space' },
  decision: { source: 'cloud', consent: false, availability: 'offline' },
  cloudSpend: null,
  quick: { ...DEFAULT_QUICK_SETTINGS },
})

/** Present once the person has set the switch, so a saved `enabled` is their choice. */
const chosen = (file: string) => file + '.chosen'
/** The mode the person last chose. Beside the settings, so an older app still reads those. */
const modeFile = (file: string) => file + '.mode'
/** A saved file that cannot be trusted turns nothing on, the microphone included. */
const unreadable = () => ({ ...defaults(), enabled: false, listenWhilePointing: false })

export function preferences(dir: string) {
  let path = ''
  let current = defaults()
  let consentRevision = 0
  const featureChoices = new Map<string, boolean>()

  function load(account: string) {
    const file = join(
      dir,
      'skyberga-' + createHash('sha256').update(account).digest('hex') + '.json',
    )

    if (path !== file) {
      consentRevision++
      path = file
      featureChoices.clear()
      current = defaults()
      try {
        const stored = JSON.parse(readFileSync(path, 'utf8')) as MutableSettings & {
          reuseMexericaKey?: unknown
        }
        const { reuseMexericaKey: legacy, ...value } = stored
        const oldModel: unknown = value.decision?.model

        if (
          value.decision?.source === 'byok' &&
          (oldModel === 'jev-1.14.0' || oldModel === undefined)
        )
          value.decision = {
            source: 'byok',
            model: JEV_MODELS.byok,
            consent: false,
            availability: 'offline',
          }

        if (legacy === true && value.decision) {
          // The old flag could be persisted before the account had an API key.
          value.decision = { ...value.decision, consent: false }
          for (const field of reuseFields) delete value[field]
        }

        if (
          isSettingsState({ ...value, mandatoryApps: [], keySaved: false }) &&
          ![...keyStatusFields, ...liveKeyFields, 'openaiLiveVoiceConnection'].some((key) =>
            Object.hasOwn(value, key),
          )
        ) {
          current = {
            ...defaults(),
            ...value,
            quick: { ...DEFAULT_QUICK_SETTINGS, ...value.quick },
          }
          // Older builds saved `enabled: false` as a default the person never chose.
          if (!existsSync(chosen(path))) current.enabled = true
          if (current.decision.source === 'openrouter') {
            current.openrouterModel = selectedOpenRouterModel(current)
            current.decision.model = current.openrouterModel
          }
        } else current = unreadable()
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') current = unreadable()
      }
    }

    return current
  }

  function feature(account: string, name: string, setting?: boolean): boolean {
    load(account)
    const file = `${path}.${name}`

    if (setting !== undefined) {
      writeFileSync(file + '.new', setting ? 'on' : 'off', { mode: 0o600 })
      renameSync(file + '.new', file)
      featureChoices.set(name, setting)

      return setting
    }
    const known = featureChoices.get(name)

    if (known !== undefined) return known
    let enabled: boolean

    try {
      enabled = readFileSync(file, 'utf8') === 'on'
    } catch (error) {
      enabled = (error as NodeJS.ErrnoException).code === 'ENOENT'
    }
    featureChoices.set(name, enabled)

    return enabled
  }

  return {
    load,
    /** Where something more about this account is kept. */
    beside(account: string, name: string) {
      load(account)

      return `${path}.${name}`
    },
    planningPreference(account: string) {
      load(account)
      try {
        const saved = readFileSync(`${path}.planning`, 'utf8')

        return isPlanningPreference(saved) ? saved : 'agent'
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'fast' : 'agent'
      }
    },
    windowWatch: (account: string, setting?: boolean) => feature(account, 'window-watch', setting),
    cornerBrowser: (account: string, setting?: boolean) =>
      feature(account, 'corner-browser', setting),
    menuBar: (account: string, setting?: boolean) => feature(account, 'menu-bar', setting),
    /** Act for who never chose one. */
    mode(account: string): SessionMode {
      load(account)
      try {
        const saved = readFileSync(modeFile(path), 'utf8')

        return SKYBERGA_MODES.find((mode) => mode === saved) ?? 'act'
      } catch {
        return 'act'
      }
    },
    rememberMode(account: string, mode: SessionMode) {
      load(account)
      writeFileSync(modeFile(path) + '.new', mode, { mode: 0o600 })
      renameSync(modeFile(path) + '.new', modeFile(path))
    },
    consentRevision: () => consentRevision,
    update(account: string, patch: SkybergaSettingsPatch, status?: JevKeyStatus) {
      const prev = load(account)

      if (!isSettingsPatch(patch)) throw new Error('Invalid settings')
      const {
        source = prev.decision.source,
        consent,
        shortcuts,
        liveConsentFor,
        planningPreference,
        quick,
        ...rest
      } = patch

      if (
        patch.liveConsent === true &&
        (!prev.enabled || !sameLiveConfig(prev.liveConfig, liveConsentFor))
      )
        throw new Error('Live choice changed')
      if (patch.liveConfig && !prev.enabled) throw new Error('Skyberga is disabled')
      const nextEnabled = patch.enabled ?? prev.enabled
      const prevQuick = prev.quick ?? { ...DEFAULT_QUICK_SETTINGS }
      const nextQuickEnabled = quick?.enabled ?? prevQuick.enabled

      if (quick && !nextEnabled && asksAnyQuickEnable(quick))
        throw new Error('Skyberga is disabled')
      if (quick && !nextQuickEnabled && asksChildQuickEnable(quick))
        throw new Error('Skyberga Quick is disabled')

      if (!canEnableReuse(prev.decision, patch, status)) throw new Error('Invalid key reuse')
      const openrouterModel = patch.openrouterModel ?? selectedOpenRouterModel(prev)
      const next = {
        ...prev,
        ...rest,
        quick: { ...prevQuick, ...quick },
        liveConfig: structuredClone(patch.liveConfig ?? prev.liveConfig ?? null),
        // Choosing what goes live is the permission for it, kept until the person turns it off.
        liveConsent: patch.liveConsent ?? (patch.liveConfig ? true : (prev.liveConsent ?? false)),
        shortcuts: { ...prev.shortcuts, ...shortcuts },
        decision: {
          ...(source === 'openrouter'
            ? { source, model: openrouterModel }
            : source === 'byok'
              ? { source, model: JEV_MODELS.byok }
              : { source }),
          // Another OpenRouter model is another receiver: the person allows it again.
          consent:
            consent ??
            (source === prev.decision.source &&
              (source !== 'openrouter' || openrouterModel === selectedOpenRouterModel(prev)) &&
              prev.decision.consent),
          availability: 'offline' as const,
        },
      }

      if (!next.decision.consent || source !== prev.decision.source)
        for (const field of reuseFields) if (patch[field] !== true) delete next[field]
      if (!isSettingsState({ ...next, mandatoryApps: [], keySaved: false }))
        throw new Error('Invalid settings')
      if (
        patch.source !== undefined ||
        patch.openrouterModel !== undefined ||
        patch.consent === false ||
        reuseFields.some((field) => patch[field] !== undefined)
      )
        consentRevision++
      writeFileSync(path + '.new', JSON.stringify(next), { mode: 0o600 })
      renameSync(path + '.new', path)
      if (planningPreference !== undefined) {
        writeFileSync(`${path}.planning.new`, planningPreference, { mode: 0o600 })
        renameSync(`${path}.planning.new`, `${path}.planning`)
      }
      if (patch.enabled !== undefined) writeFileSync(chosen(path), '', { mode: 0o600 })
      current = next

      return current
    },
  }
}
