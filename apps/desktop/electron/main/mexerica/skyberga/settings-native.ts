// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { basename, isAbsolute, join } from 'node:path'

import { windowsLive } from '../../skyberga/live/live-preferences.ts'

import { jevKeyAccount } from './decision-http.ts'
import {
  DEFAULT_QUICK_SETTINGS,
  isProtectedApp,
  isSettingsState,
  keyStatusFields,
  reuseFields,
} from './settings-wire.ts'

import type { PlanningAiView } from '../../../../../../packages/skyberga/src/planning-ai.ts'
import type {
  JevKeySource,
  JevKeyStatus,
  OpenRouterDecisionModel,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { VoiceConnectionAvailability } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { ProtectedApp } from '../../../../src/mexerica/skyberga/bridge.ts'
import type { OpenCredentialDialog } from './credential-window.ts'
import type { TrustedFrame } from './ipc.ts'
import type { Surface } from './safety-gate.ts'
import type { SessionOwner as Owner, SkybergaSessionController } from './session-controller.ts'
import type {
  MutableSettings,
  SkybergaSettingsPatch,
  SkybergaSettingsState,
} from './settings-wire.ts'
import type { Dialog, WebContents, Protocol } from 'electron'

export type SettingsOptions = {
  trusted: (sender: WebContents) => TrustedFrame | undefined
  authSignal?: () => AbortSignal
  controller: Pick<
    SkybergaSessionController,
    'snapshot' | 'readCropPreview' | 'subscribe' | 'pointProtectionChanged'
  >
  /** The window in front, looked at without holding the process. Left out, the controller looks. */
  look?: (signal: AbortSignal) => Promise<Surface | null>
  protocol: Pick<Protocol, 'handle' | 'unhandle'>
  load: (owner: Owner) => Promise<MutableSettings>
  /** Persist just the checked patch. The app setting does not override the backend feature flag. */
  update: (owner: Owner, patch: SkybergaSettingsPatch, status?: JevKeyStatus) => Promise<void>
  keychain: {
    get: (account: string) => Promise<string | null>
    set: (account: string, value: string) => Promise<void>
  }
  liveKeys?: () => Promise<{ geminiLiveKeySaved: boolean; openaiRealtimeKeySaved: boolean }>
  voiceConnection?: (sender: WebContents, refresh: boolean) => Promise<VoiceConnectionAvailability>
  planningAi?: (owner: Owner) => PlanningAiView | undefined
  credentials?: ReturnType<typeof import('./decision-credentials.ts').createDecisionCredentials>
  manageDecisionKey?: (
    sender: WebContents,
    key: { source: JevKeySource; openrouterModel: OpenRouterDecisionModel },
    revoke: () => Promise<void>,
    current: () => boolean,
  ) => Promise<boolean>
  directTest?: (source: 'gemini' | 'openai', key: string, signal: AbortSignal) => Promise<unknown>
  openCredential: OpenCredentialDialog
  pickApp: () => Promise<ProtectedApp | null>
  cloudTest: (owner: Owner) => Promise<unknown>
  /** The engine in use or why it cannot act (MEP-1078); read only, nothing installs. */
  engine?: () => Promise<unknown>
  byokTest: (key: string, signal: AbortSignal) => Promise<unknown>
  openrouterTest?: (
    key: string,
    model: OpenRouterDecisionModel,
    signal: AbortSignal,
  ) => Promise<unknown>
  now?: () => number
}

export const hasDecisionKey = async (keychain: SettingsOptions['keychain'], source: JevKeySource) =>
  Boolean(await keychain.get(jevKeyAccount(source)).catch(() => null))

async function installedKeyStatus(keychain: SettingsOptions['keychain']): Promise<JevKeyStatus> {
  const [keySaved, openrouterKeySaved, geminiKeySaved, openaiKeySaved] = await Promise.all(
    (['byok', 'openrouter', 'gemini', 'openai'] as const).map((source) =>
      hasDecisionKey(keychain, source),
    ),
  )

  return { keySaved, openrouterKeySaved, geminiKeySaved, openaiKeySaved }
}

export const shortcutAllowed = (combo: string) => {
  const keys = combo.split('+')
  const modifiers = keys.filter((key) => ['ctrl', 'alt', 'mod', 'shift'].includes(key))
  const normalKeys = keys.filter((key) => !modifiers.includes(key))

  return (
    new Set(keys).size === keys.length &&
    !(keys.includes('ctrl') && keys.includes('alt')) &&
    normalKeys.length <= 1 &&
    (normalKeys.length === 0
      ? modifiers.length >= 2
      : modifiers.some((key) => key !== 'shift') &&
        /^[a-z0-9]$|^(?:space|enter|tab|backspace|up|down|left|right|f[1-9]|f1\d)$/.test(
          normalKeys[0],
        ))
  )
}

export const systemApps: readonly ProtectedApp[] = [
  { bundleId: 'com.1password.1password', name: '1Password' },
  { bundleId: 'com.bitwarden.desktop', name: 'Bitwarden' },
  { bundleId: 'com.apple.keychainaccess', name: 'Keychain Access' },
  { bundleId: 'com.apple.Passwords', name: 'Passwords' },
  { bundleId: 'com.apple.systempreferences', name: 'System Settings' },
]

export async function pickMacProtectedApp(
  dialog: Pick<Dialog, 'showOpenDialog'>,
): Promise<ProtectedApp | null> {
  const picked = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'Applications', extensions: ['app'] }],
  })
  const file = picked.filePaths[0]

  if (picked.canceled || !file || !isAbsolute(file) || !file.endsWith('.app')) return null
  try {
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const { stdout } = await promisify(execFile)(
      '/usr/bin/plutil',
      ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', join(file, 'Contents', 'Info.plist')],
      { timeout: 1000, maxBuffer: 4096 },
    )
    const app = { bundleId: stdout.trim(), name: basename(file, '.app') }

    return isProtectedApp(app) ? app : null
  } catch {
    return null
  }
}

export async function settingsView(
  options: SettingsOptions,
  user: Owner,
  mandatoryApps: readonly ProtectedApp[],
  mandatory: ReadonlySet<string>,
  sender?: WebContents,
  refresh = false,
): Promise<SkybergaSettingsState> {
  const availability = sender && options.voiceConnection?.(sender, refresh)
  const keys = options.manageDecisionKey
    ? await installedKeyStatus(options.keychain)
    : options.credentials
      ? await options.credentials.status()
      : {
          keySaved: await hasDecisionKey(options.keychain, 'byok'),
          openrouterKeySaved: await hasDecisionKey(options.keychain, 'openrouter'),
        }
  const liveKeys = await options.liveKeys?.()
  const values = await options.load(user)
  const openaiLiveVoiceConnection = await availability
  const planningAi = options.planningAi?.(user)
  const liveConfig =
    process.platform === 'win32' && values.liveConfig?.credentialSource !== 'cloud'
      ? null
      : (values.liveConfig ?? null)
  const value = {
    ...(planningAi && { planningAi }),
    ...Object.fromEntries(
      keyStatusFields.filter((key) => Object.hasOwn(keys, key)).map((key) => [key, keys[key]]),
    ),
    keySaved: keys.keySaved,
    ...(!options.manageDecisionKey &&
      Object.fromEntries(
        reuseFields.filter((key) => Object.hasOwn(values, key)).map((key) => [key, values[key]]),
      )),
    ...(liveKeys && {
      geminiLiveKeySaved: liveKeys.geminiLiveKeySaved,
      openaiRealtimeKeySaved: liveKeys.openaiRealtimeKeySaved,
    }),
    ...(windowsLive() && { windowsLive: true }),
    liveConfig,
    liveConsent: liveConfig !== null && values.liveConsent === true,
    ...(openaiLiveVoiceConnection && { openaiLiveVoiceConnection }),
    ...(values.liveCapCents !== undefined && { liveCapCents: values.liveCapCents }),
    quick: { ...DEFAULT_QUICK_SETTINGS, ...values.quick },
    enabled: values.enabled,
    allowAct: values.allowAct,
    listenWhilePointing: values.listenWhilePointing,
    ...(typeof values.windowWatch === 'boolean' && { windowWatch: values.windowWatch }),
    ...(typeof values.cornerBrowser === 'boolean' && { cornerBrowser: values.cornerBrowser }),
    ...(typeof values.menuBar === 'boolean' && { menuBar: values.menuBar }),
    ...(typeof values.seesWindow === 'boolean' && { seesWindow: values.seesWindow }),
    ...(values.openrouterModel !== undefined && { openrouterModel: values.openrouterModel }),
    decision: values.decision,
    shortcuts: values.shortcuts,
    cloudSpend: values.cloudSpend,
    userApps: values.userApps.filter((app) => !mandatory.has(app.bundleId.toLowerCase())),
    mandatoryApps,
  }

  if (!isSettingsState(value)) throw new Error('Skyberga settings unavailable')

  return structuredClone(value)
}
