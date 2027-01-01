// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { syncBrandWordmarks } from './icons'
import { DEFAULT_X_HANDLES_SETTING, migrateXHandlesSetting } from './x-mentions'
import { readComposerSendKeyMode } from '../mexerica/composer-send'

import type { ComposerSendKeyMode } from '../mexerica/composer-send'
import type { BackgroundMode, DriverMode } from './protocol'

export const SUPPORTED_LOCALES = [
  'en',
  'pt-BR',
  'pt-PT',
  'es',
  'es-AR',
  'fr',
  'id',
  'ja',
  'ko',
  'th',
  'zh-CN',
  'zh-TW',
  'hi',
  'it',
  'bn',
  'ru',
  'ur',
  'gn',
  'de',
  'pl',
  'uk',
] as const

export type ExtensionLocale = (typeof SUPPORTED_LOCALES)[number]
export type ThemePref = 'system' | 'light' | 'dark'
export type LanguagePref = 'auto' | ExtensionLocale

export type StoredAuth = {
  serverUrl: string
  token: string
  user: {
    id: string
    email: string
    name?: string
  }
}

export type ExtensionSettings = {
  serverUrl: string
  driverMode: DriverMode
  backgroundMode: BackgroundMode
  /** The person's answer about using every open tab and account; missing until they answer. */
  browserAccess?: boolean
  theme: ThemePref
  language: LanguagePref
  notifications: boolean
  composerSendKeyMode: ComposerSendKeyMode
  /** Shows code written in a message in a code block. */
  detectCode: boolean
  xMentionsEnabled: boolean
  xMentionsHandles: string
  xMentionsBotSessionId?: string
  xMentionsBotByTeam?: Record<string, string>
  lastTeamId?: string
  lastSessionId?: string
  lastRuntimeId?: string
}

export const DEFAULT_SERVER_URL = 'https://api.mexerica.app'

export const DEFAULT_SETTINGS: ExtensionSettings = {
  serverUrl: DEFAULT_SERVER_URL,
  driverMode: 'ask',
  backgroundMode: 'tab-group',
  theme: 'system',
  language: 'auto',
  notifications: false,
  composerSendKeyMode: 'enter-to-send',
  detectCode: true,
  xMentionsEnabled: true,
  xMentionsHandles: DEFAULT_X_HANDLES_SETTING,
}

const KEYS = {
  auth: 'mexerica.auth',
  settings: 'mexerica.settings',
  onboarded: 'mexerica.onboarded',
} as const

export async function loadSettings(): Promise<ExtensionSettings> {
  const raw = await chrome.storage.local.get(KEYS.settings)
  const saved = raw[KEYS.settings] as Partial<ExtensionSettings> | undefined

  const settings = { ...DEFAULT_SETTINGS, ...(saved ?? {}) }

  return {
    ...settings,
    composerSendKeyMode: readComposerSendKeyMode(settings.composerSendKeyMode),
    xMentionsHandles:
      migrateXHandlesSetting(settings.xMentionsHandles) ?? DEFAULT_X_HANDLES_SETTING,
  }
}

export async function saveSettings(patch: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  const next = { ...(await loadSettings()), ...patch }

  await chrome.storage.local.set({ [KEYS.settings]: next })

  return next
}

export async function loadAuth(): Promise<StoredAuth | null> {
  const raw = await chrome.storage.local.get(KEYS.auth)
  const auth = raw[KEYS.auth] as StoredAuth | undefined

  if (!auth?.token || !auth.serverUrl || !auth.user?.id) return null

  return auth
}

export function accountKey(auth: StoredAuth): string {
  return `${auth.serverUrl} ${auth.user.id}`
}

/** One yes: every open tab becomes reachable and steps stop asking, except the protected ones. */
export async function answerBrowserAccess(allowed: boolean): Promise<ExtensionSettings> {
  const { browserAccess } = await loadSettings()

  return saveSettings({
    browserAccess: allowed,
    ...(allowed ? { driverMode: 'auto' as const } : {}),
    ...(!allowed && browserAccess ? { driverMode: 'ask' as const } : {}),
  })
}

export async function saveAuth(auth: StoredAuth | null): Promise<void> {
  const previous = await loadAuth()
  const sameAccount = auth && previous && accountKey(previous) === accountKey(auth)

  if (!sameAccount && (await loadSettings()).browserAccess !== undefined) {
    await answerBrowserAccess(false)
    await saveSettings({ browserAccess: undefined })
  }
  if (!auth) {
    await chrome.storage.local.remove(KEYS.auth)

    return
  }
  await chrome.storage.local.set({ [KEYS.auth]: auth })
}

export async function markOnboarded(): Promise<void> {
  await chrome.storage.local.set({ [KEYS.onboarded]: true })
}

export async function isOnboarded(): Promise<boolean> {
  const raw = await chrome.storage.local.get(KEYS.onboarded)

  return raw[KEYS.onboarded] === true
}

export function applyTheme(theme: ThemePref): void {
  const prefersDark =
    typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)').matches : true
  const resolved = theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme

  document.documentElement.dataset.theme = resolved
  syncBrandWordmarks()
}
