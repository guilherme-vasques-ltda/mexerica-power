// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isPlanningPreference } from '../../../../../../packages/skyberga/src/planning-ai.ts'
import {
  isJevSource,
  isMexericaKeyReuse,
  isOpenRouterDecisionModel,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import {
  validLivePatch,
  sameLiveConfig,
} from '../../../../src/mexerica/skyberga/live-preferences.ts'
import {
  asksAnyQuickEnable,
  asksChildQuickEnable,
  DEFAULT_QUICK_SETTINGS,
  effectiveQuickSettings,
  fields,
  isShortcut,
  liveKeyFields,
  optionalKeyFields,
  readApp,
  readConnectionVerdict,
  readKeyPrompt,
  readSettings,
  selectedOpenRouterModel,
  reuseField,
  reuseFields,
  validQuickPatch,
} from '../../../../src/mexerica/skyberga/settings-shape.ts'

import type {
  DecisionConfig,
  JevKeyStatus,
  JevSource,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  ConnectionTest,
  KeyPromptResult,
  ProtectedApp,
  SkybergaSettingsBridge,
  SkybergaSettingsPatch,
  SkybergaSettingsState,
} from '../../../../src/mexerica/skyberga/bridge.ts'

export type {
  ConnectionTest,
  KeyPromptResult,
  SkybergaSettingsBridge,
  SkybergaSettingsPatch,
  SkybergaSettingsState,
}
export {
  asksAnyQuickEnable,
  asksChildQuickEnable,
  DEFAULT_QUICK_SETTINGS,
  effectiveQuickSettings,
  selectedOpenRouterModel,
  fields,
  reuseFields,
  liveKeyFields,
  sameLiveConfig,
}
export const keyStatusFields = [
  'keySaved',
  ...optionalKeyFields,
] as const satisfies readonly (keyof JevKeyStatus)[]

type ReuseSettings = Partial<Record<(typeof reuseFields)[number], boolean>>

// Account consent only applies to the same selection in the active session.
export function withSessionConsent(
  saved: DecisionConfig,
  active?: DecisionConfig | null,
): DecisionConfig {
  const consent =
    saved.consent &&
    active?.source === saved.source &&
    active.model === saved.model &&
    active.consent

  return { ...saved, consent }
}

export function reuseFor({ source, consent }: DecisionConfig, settings: ReuseSettings) {
  if (source !== 'gemini' && source !== 'openai') return
  const projection = { source, consent, reuseMexericaKey: settings[reuseField[source]] }

  return isMexericaKeyReuse(projection) ? projection : undefined
}

export function wantsReuse(patch: ReuseSettings) {
  return reuseFields.some((key) => patch[key] === true)
}

export function canEnableReuse(
  previous: DecisionConfig,
  patch: SkybergaSettingsPatch,
  status?: JevKeyStatus,
) {
  const source = patch.source ?? previous.source
  const consent = patch.consent ?? (source === previous.source && previous.consent)

  return reuseFields.every(
    (key) =>
      patch[key] !== true ||
      (consent &&
        (key === reuseField.gemini
          ? source === 'gemini' && status?.geminiMexericaKeyAvailable === true
          : source === 'openai' && status?.openaiMexericaKeyAvailable === true)),
  )
}

export type MutableSettings = Omit<
  SkybergaSettingsState,
  | keyof JevKeyStatus
  | 'mandatoryApps'
  | 'openaiLiveVoiceConnection'
  | 'windowsLive'
  | 'planningAi'
  | (typeof liveKeyFields)[number]
>

export const SETTINGS_IPC = {
  liveChange: 'skyberga:v2:settings:liveChange',
  load: 'skyberga:v2:settings:load',
  update: 'skyberga:v2:settings:update',
  pickApp: 'skyberga:v2:settings:pickApp',
  openKeyPrompt: 'skyberga:v2:settings:openKeyPrompt',
  testConnection: 'skyberga:v2:settings:testConnection',
  engine: 'skyberga:v2:settings:engine',
  crop: 'skyberga:v2:getCropPreviewSrc',
  focus: 'skyberga:v2:focusRequest',
  resize: 'skyberga:v2:resizeContent',
} as const
export const CROP_SCHEME = 'skyberga-crop'
export type FocusTarget = 'composer' | 'approval'
export const isFocusTarget = (value: unknown): value is FocusTarget =>
  value === 'composer' || value === 'approval'
export { isCropRef } from '../../../../../../packages/skyberga/src/v1.3.ts'
export const isCropUrl = (v: unknown): v is string =>
  typeof v === 'string' && /^skyberga-crop:\/\/preview\/[a-f0-9]{64}$/.test(v)
export const isProtectedApp = (v: unknown): v is ProtectedApp => readApp(v) !== null
const apps = (v: unknown): v is ProtectedApp[] =>
  Array.isArray(v) && v.length <= 100 && Array.from(v).every(isProtectedApp)

export function isSettingsPatch(v: unknown): v is SkybergaSettingsPatch {
  if (
    !fields(
      v,
      [
        'liveConfig',
        'liveConsent',
        'liveConsentFor',
        'liveCapCents',
        'enabled',
        'allowAct',
        'listenWhilePointing',
        'windowWatch',
        'cornerBrowser',
        'menuBar',
        'seesWindow',
        'planningPreference',
        'userApps',
        'shortcuts',
        'source',
        'openrouterModel',
        'consent',
        'quick',
        ...reuseFields,
      ],
      false,
    )
  )
    return false
  if (Object.hasOwn(v, 'openrouterModel') && !isOpenRouterDecisionModel(v.openrouterModel))
    return false
  if (!validLivePatch(v)) return false
  if (Object.hasOwn(v, 'planningPreference') && !isPlanningPreference(v.planningPreference))
    return false
  if (!validQuickPatch(v)) return false
  for (const key of [
    'enabled',
    'allowAct',
    'listenWhilePointing',
    'windowWatch',
    'cornerBrowser',
    'menuBar',
    'seesWindow',
    'consent',
    ...reuseFields,
  ]) {
    if (Object.hasOwn(v, key) && typeof v[key] !== 'boolean') return false
  }
  if (Object.hasOwn(v, 'source') && !isJevSource(v.source)) return false
  if (Object.hasOwn(v, 'userApps') && !apps(v.userApps)) return false
  if (Object.hasOwn(v, 'shortcuts')) {
    if (!fields(v.shortcuts, ['pointAndAsk', 'focusHud'], false)) return false
    if (!Object.values(v.shortcuts).every(isShortcut)) return false
  }

  return true
}

export const isSettingsState = (v: unknown): v is SkybergaSettingsState => readSettings(v) !== null
export const isKeyPromptResult = (v: unknown): v is KeyPromptResult => readKeyPrompt(v) !== null
export const isConnectionTest = (v: unknown, source?: JevSource): v is ConnectionTest =>
  readConnectionVerdict(v, source) !== null
