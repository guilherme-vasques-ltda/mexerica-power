// Pure wire readers shared by main, preload and renderer. Copy only recognized fields.
import {
  DECISION_ERRORS,
  isDecisionConfig,
  isJevModelFor,
  JEV_MODELS,
  isOpenRouterDecisionModel,
  isJevKeyStatus,
  isJevModel,
  isLiveConfig,
} from '../../../../../packages/skyberga/src/v1.4.ts'

import type {
  ConnectionTest,
  JevSource,
  KeyPromptResult,
  ProtectedApp,
  SkybergaSettingsState,
} from './bridge.ts'

export function selectedOpenRouterModel({
  decision,
  openrouterModel,
}: Pick<SkybergaSettingsState, 'decision' | 'openrouterModel'>) {
  return (
    (decision.source === 'openrouter' ? decision.model : undefined) ??
    openrouterModel ??
    JEV_MODELS.openrouter
  )
}

type Loose = Record<string, unknown>

const BUNDLE_ID = /^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9_-]+)+$/
const SHORTCUT = /^[a-z0-9]+(?:\+[a-z0-9]+){0,4}$/
const CURRENCY = /^[A-Z]{3}$/
const MAX_BUNDLE_ID = 255
const MAX_APP_NAME = 160
const MAX_APPS = 100
const MAX_SHORTCUT = 48
const STATE = [
  'enabled',
  'allowAct',
  'listenWhilePointing',
  'shortcuts',
  'mandatoryApps',
  'userApps',
  'decision',
  'keySaved',
  'cloudSpend',
]

// What the key status of the contract may carry besides `keySaved`. A main that does not know
// a source leaves its fields out, and they are then read as "no".
export const optionalKeyFields = [
  'openrouterKeySaved',
  'geminiKeySaved',
  'openaiKeySaved',
  'geminiMexericaKeyAvailable',
  'openaiMexericaKeyAvailable',
  'geminiOAuthOnly',
  'openaiOAuthOnly',
] as const
// The person's request to use the key Mexerica already holds, per source. Not part of the key
// status: finding a key never asks for it.
export const reuseField = {
  gemini: 'geminiReuseMexericaKey',
  openai: 'openaiReuseMexericaKey',
} as const
export const reuseFields = Object.values(reuseField)
export const liveKeyFields = ['geminiLiveKeySaved', 'openaiRealtimeKeySaved'] as const
const STATE_OPTIONAL = [...optionalKeyFields, ...reuseFields, ...liveKeyFields] as const
const LIVE = ['liveConfig', 'liveConsent'] as const

type Optional = Pick<SkybergaSettingsState, (typeof STATE_OPTIONAL)[number]>

/** The optional yes/no fields main named, copied one by one. Null when one is not yes or no. */
function readOptional(value: Loose): Optional | null {
  const named: Record<string, boolean> = {}

  for (const field of STATE_OPTIONAL) {
    if (!Object.hasOwn(value, field)) continue
    const said = value[field]

    if (typeof said !== 'boolean') return null
    named[field] = said
  }
  const status: Loose = { keySaved: value.keySaved }

  for (const field of optionalKeyFields) if (field in named) status[field] = named[field]

  // The contract's own check: a provider is never both "has a key in Mexerica" and "signed in
  // with a subscription only".
  return isJevKeyStatus(status) ? named : null
}
type Live = Pick<SkybergaSettingsState, (typeof LIVE)[number]>

/**
 * The Live choices main named, or undefined when they are not right. The config is the
 * contract's, whole: a provider, a credential and at least one medium, at no more than one
 * frame per second. A permission with nothing chosen is not a permission, and is refused.
 */
function readLive(value: Loose): Live | undefined {
  const live: Live = {}

  if (Object.hasOwn(value, 'liveConfig')) {
    const config = value.liveConfig

    if (config !== null && !isLiveConfig(config)) return undefined
    live.liveConfig = config === null ? null : { ...config }
  }
  if (Object.hasOwn(value, 'liveConsent')) {
    if (typeof value.liveConsent !== 'boolean') return undefined
    live.liveConsent = value.liveConsent
  }

  return live.liveConsent === true && !live.liveConfig ? undefined : live
}
const REASONS: ReadonlySet<unknown> = new Set([
  'offline',
  'invalid_key',
  DECISION_ERRORS.gemini.invalid_key,
  'missing_key',
  'budget_exhausted',
  'consent_required',
])

/** A plain object with only the named fields: all of them when `exact`, any of them if not. */
export function fields(value: unknown, allowed: readonly string[], exact = true): value is Loose {
  if (typeof value !== 'object' || value === null) return false
  const proto: unknown = Object.getPrototypeOf(value)

  if (proto !== Object.prototype && proto !== null) return false
  const keys = Reflect.ownKeys(value)

  return (
    (!exact || keys.length === allowed.length) &&
    keys.every((key) => typeof key === 'string' && allowed.includes(key))
  )
}

export const isShortcut = (value: unknown): value is string =>
  typeof value === 'string' && SHORTCUT.test(value) && value.length <= MAX_SHORTCUT
const isCents = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

export function readApp(value: unknown): ProtectedApp | null {
  if (!fields(value, ['bundleId', 'name'])) return null
  const { bundleId, name } = value

  if (
    typeof bundleId !== 'string' ||
    !BUNDLE_ID.test(bundleId) ||
    bundleId.length > MAX_BUNDLE_ID ||
    typeof name !== 'string' ||
    name.trim().length === 0 ||
    name.length > MAX_APP_NAME
  )
    return null

  return { bundleId, name }
}

function readApps(value: unknown): ProtectedApp[] | null {
  if (!Array.isArray(value) || value.length > MAX_APPS) return null
  // `Array.from` turns a hole into a value, so a hole is refused like any other non-app.
  const apps = Array.from(value as unknown[], readApp)

  return apps.every((app) => app !== null) ? apps : null
}

/** The month's spend, null when main does not know it, or undefined when it is not right. */
function readSpend(value: unknown): SkybergaSettingsState['cloudSpend'] | undefined {
  if (value === null) return null
  if (!fields(value, ['spentCents', 'capCents', 'currency'])) return undefined
  const { spentCents, capCents, currency } = value

  if (
    !isCents(spentCents) ||
    !isCents(capCents) ||
    typeof currency !== 'string' ||
    !CURRENCY.test(currency)
  )
    return undefined

  return { spentCents, capCents, currency }
}

/** The settings as main sent them, copied field by field. Null when anything is not right. */
export function readSettings(value: unknown): SkybergaSettingsState | null {
  if (!fields(value, [...STATE, ...STATE_OPTIONAL, ...LIVE, 'openrouterModel'], false)) return null
  if (!STATE.every((name) => Object.hasOwn(value, name))) return null
  const { shortcuts, decision, openrouterModel } = value

  if (Object.hasOwn(value, 'openrouterModel') && !isOpenRouterDecisionModel(openrouterModel))
    return null
  const switches = [value.enabled, value.allowAct, value.listenWhilePointing, value.keySaved]
  const optional = switches.every((on) => typeof on === 'boolean') ? readOptional(value) : null
  const mandatoryApps = readApps(value.mandatoryApps)
  const userApps = readApps(value.userApps)
  const cloudSpend = readSpend(value.cloudSpend)
  const live = readLive(value)

  if (
    !optional ||
    !live ||
    !fields(shortcuts, ['pointAndAsk', 'focusHud']) ||
    !isShortcut(shortcuts.pointAndAsk) ||
    !isShortcut(shortcuts.focusHud) ||
    !mandatoryApps ||
    !userApps ||
    cloudSpend === undefined ||
    !isDecisionConfig(decision) ||
    (decision.source === 'openrouter' &&
      openrouterModel !== undefined &&
      decision.model !== undefined &&
      decision.model !== openrouterModel) ||
    (optional[reuseField.gemini] === true && (!decision.consent || decision.source !== 'gemini')) ||
    (optional[reuseField.openai] === true && (!decision.consent || decision.source !== 'openai'))
  )
    return null

  return {
    enabled: value.enabled === true,
    allowAct: value.allowAct === true,
    listenWhilePointing: value.listenWhilePointing === true,
    shortcuts: { pointAndAsk: shortcuts.pointAndAsk, focusHud: shortcuts.focusHud },
    mandatoryApps,
    userApps,
    // Copied field by field. The model, when main names it, is the one of that source: the
    // contract refuses any other pair.
    decision: {
      source: decision.source,
      consent: decision.consent,
      availability: decision.availability,
      ...(decision.model === undefined ? {} : { model: decision.model }),
    } as SkybergaSettingsState['decision'],
    ...(isOpenRouterDecisionModel(openrouterModel) ? { openrouterModel } : {}),
    keySaved: value.keySaved === true,
    ...optional,
    ...live,
    cloudSpend,
  }
}

export function readKeyPrompt(value: unknown): KeyPromptResult | null {
  if (!fields(value, ['saved', 'settings']) || typeof value.saved !== 'boolean') return null
  const settings = readSettings(value.settings)

  return settings ? { saved: value.saved, settings } : null
}

type Passed = Extract<ConnectionTest, { ok: true }>
type Failed = Extract<ConnectionTest, { ok: false }>

function readPassed(value: object): Passed | null {
  if (!fields(value, ['ok', 'latencyMs', 'model'], false)) return null
  const { latencyMs, model } = value
  const named = Object.hasOwn(value, 'model')

  if (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs) || latencyMs < 0) return null
  // One of the models of the contract. Whether it is the one of the source that was asked is
  // checked where the source is known.
  if (named && !isJevModel(model)) return null

  return named && isJevModel(model) ? { ok: true, latencyMs, model } : { ok: true, latencyMs }
}

function readFailed(value: object): Failed | null {
  if (!fields(value, ['ok', 'reason', 'status'], false) || value.ok !== false) return null
  const { status } = value
  const reason = value.reason as Failed['reason']

  if (!REASONS.has(reason)) return null
  if (!Object.hasOwn(value, 'status')) return { ok: false, reason }
  if (typeof status !== 'number' || !Number.isInteger(status) || status < 100 || status > 599)
    return null

  return { ok: false, reason, status }
}

/** A test's answer exactly as main may give it, or null. The time is kept as it was measured. */
export function readConnectionVerdict(value: unknown, source?: JevSource): ConnectionTest | null {
  if (typeof value !== 'object' || value === null) return null

  const result = (value as Loose).ok === true ? readPassed(value) : readFailed(value)

  if (!result || source === undefined) return result
  if (result.ok)
    return result.model === undefined || isJevModelFor(source, result.model) ? result : null

  return result.reason === DECISION_ERRORS.gemini.invalid_key && source !== 'gemini' ? null : result
}

/** A test's answer in its known shape. Anything else reads as no answer at all. */
export function readConnectionTest(value: unknown, source?: JevSource): ConnectionTest {
  return readConnectionVerdict(value, source) ?? { ok: false, reason: 'offline' }
}
