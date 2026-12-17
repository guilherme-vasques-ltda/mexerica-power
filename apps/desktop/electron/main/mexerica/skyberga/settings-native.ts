// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawn } from 'node:child_process'
import { basename, isAbsolute, join } from 'node:path'
import { isDirectSource, jevKeyAccount } from './decision-http.ts'
import {
  DEFAULT_QUICK_SETTINGS,
  isProtectedApp,
  isSettingsState,
  keyStatusFields,
  reuseFields,
} from './settings-wire.ts'
import type { ProtectedApp } from '../../../../src/mexerica/skyberga/bridge.ts'
import type {
  JevKeySource,
  JevKeyStatus,
  OpenRouterDecisionModel,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  MutableSettings,
  SkybergaSettingsPatch,
  SkybergaSettingsState,
} from './settings-wire.ts'
import type { Dialog, WebContents, Protocol } from 'electron'

import type { SessionOwner as Owner, SkybergaSessionController } from './session-controller.ts'
import type { TrustedFrame } from './ipc.ts'

export type SettingsOptions = {
  trusted: (sender: WebContents) => TrustedFrame | undefined
  controller: Pick<
    SkybergaSessionController,
    'snapshot' | 'readCropPreview' | 'subscribe' | 'pointProtectionChanged'
  >
  protocol: Pick<Protocol, 'handle' | 'unhandle'>
  mandatoryApps?: readonly ProtectedApp[]
  load: (owner: Owner) => Promise<MutableSettings>
  /** Persist just the checked patch. The app setting does not override the backend feature flag. */
  update: (owner: Owner, patch: SkybergaSettingsPatch, status?: JevKeyStatus) => Promise<void>
  keychain: {
    get: (account: string) => Promise<string | null>
    set: (account: string, value: string) => Promise<void>
  }
  liveKeys?: () => Promise<{ geminiLiveKeySaved: boolean; openaiRealtimeKeySaved: boolean }>
  credentials?: ReturnType<typeof import('./decision-credentials.ts').createDecisionCredentials>
  manageByok?: (revoke: () => Promise<void>, current: () => boolean) => Promise<boolean>
  directTest?: (source: 'gemini' | 'openai', key: string, signal: AbortSignal) => Promise<unknown>
  prompt: (source: JevKeySource) => Promise<string | null>
  pickApp: () => Promise<ProtectedApp | null>
  cloudTest: (owner: Owner) => Promise<unknown>
  byokTest: (key: string) => Promise<unknown>
  openrouterTest?: (
    key: string,
    model: OpenRouterDecisionModel,
    signal: AbortSignal,
  ) => Promise<unknown>
  now?: () => number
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

/** AppKit secure text input over a private pipe. The caller stores the value in its provider Keychain. */
export function nativeTypeSafePrompt(
  executable: string,
  source: JevKeySource = 'byok',
  testFirst?: { test: string; cancel: string; detail: string },
): Promise<string | null> {
  if (!isAbsolute(executable) || process.platform !== 'darwin') return Promise.resolve(null)
  const direct = isDirectSource(source)
  const name = source === 'gemini' ? 'Gemini Decisions' : 'OpenAI Decisions'
  const args = direct
    ? [
        '-e',
        'text returned of (display dialog "Enter the API key for ' +
          name +
          '." with title "Skyberga" default answer "" with hidden answer buttons {"Cancel", "Save"} default button "Save" cancel button "Cancel")',
      ]
    : testFirst
      ? ['--key-probe', source, testFirst.test, testFirst.cancel, testFirst.detail]
      : ['--key-prompt', source]

  return new Promise((resolve) => {
    const child = spawn(direct ? '/usr/bin/osascript' : executable, args, {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const parts: Buffer[] = []
    let bytes = 0

    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes <= 2048) parts.push(chunk)
      else {
        chunk.fill(0)
        child.kill('SIGKILL')
      }
    })
    child.once('error', () => resolve(null))
    child.once('close', (code) => {
      const data = Buffer.concat(parts)
      const key = code === 0 && bytes <= 2048 ? data.toString('utf8').trim() : null

      data.fill(0)
      for (const part of parts) part.fill(0)
      resolve(key || null)
    })
  })
}

export async function settingsView(
  options: SettingsOptions,
  user: Owner,
  mandatoryApps: readonly ProtectedApp[],
  mandatory: ReadonlySet<string>,
): Promise<SkybergaSettingsState> {
  const keys = options.manageByok
    ? { keySaved: Boolean(await options.keychain.get(jevKeyAccount('byok')).catch(() => null)) }
    : options.credentials
      ? await options.credentials.status()
      : {
          keySaved: Boolean(await options.keychain.get(jevKeyAccount('byok')).catch(() => null)),
          openrouterKeySaved: Boolean(
            await options.keychain.get(jevKeyAccount('openrouter')).catch(() => null),
          ),
        }
  const liveKeys = await options.liveKeys?.()
  const values = await options.load(user)
  const value = {
    ...Object.fromEntries(
      keyStatusFields.filter((key) => Object.hasOwn(keys, key)).map((key) => [key, keys[key]]),
    ),
    keySaved: keys.keySaved,
    ...(!options.manageByok &&
      Object.fromEntries(
        reuseFields.filter((key) => Object.hasOwn(values, key)).map((key) => [key, values[key]]),
      )),
    ...(liveKeys && {
      geminiLiveKeySaved: liveKeys.geminiLiveKeySaved,
      openaiRealtimeKeySaved: liveKeys.openaiRealtimeKeySaved,
    }),
    liveConfig: values.liveConfig ?? null,
    liveConsent: values.liveConsent === true,
    quick: { ...DEFAULT_QUICK_SETTINGS, ...values.quick },
    enabled: values.enabled,
    allowAct: values.allowAct,
    listenWhilePointing: values.listenWhilePointing,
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
