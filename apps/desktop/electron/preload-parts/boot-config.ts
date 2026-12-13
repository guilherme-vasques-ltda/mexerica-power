// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

const BOOT_CONFIG_ARG_PREFIX = '--mexerica-boot='
const BOOT_CONFIG_STORAGE_KEY = '__mexerica_boot_config'
const FALLBACK_API_URL = 'https://api.mexerica.app'

export type PreloadBootConfig = {
  bootId: string
  rev: number
  apiUrl: string
  sendDiagnostics: boolean
  sendUsageData: boolean
}

const DEFAULT_CONFIG: PreloadBootConfig = {
  bootId: '',
  rev: 0,
  apiUrl: FALLBACK_API_URL,
  sendDiagnostics: false,
  sendUsageData: false,
}

function isBootConfig(value: unknown): value is PreloadBootConfig {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>

  return (
    typeof v.bootId === 'string' &&
    v.bootId.length > 0 &&
    typeof v.rev === 'number' &&
    Number.isInteger(v.rev) &&
    v.rev >= 0 &&
    typeof v.apiUrl === 'string' &&
    v.apiUrl.length > 0 &&
    typeof v.sendDiagnostics === 'boolean' &&
    typeof v.sendUsageData === 'boolean'
  )
}

export function parseBootConfigArg(argv: readonly string[]): PreloadBootConfig | null {
  const raw = argv.find((arg) => arg.startsWith(BOOT_CONFIG_ARG_PREFIX))

  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(raw.slice(BOOT_CONFIG_ARG_PREFIX.length)))

    return isBootConfig(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function resolveInitialBootConfig(
  argv: readonly string[],
  storage?: Pick<Storage, 'getItem'> | null,
): PreloadBootConfig {
  const fromArg = parseBootConfigArg(argv) ?? DEFAULT_CONFIG

  if (!fromArg.bootId || !storage) return { ...fromArg }
  try {
    const raw = storage.getItem(BOOT_CONFIG_STORAGE_KEY)

    if (!raw) return { ...fromArg }
    const stored: unknown = JSON.parse(raw)

    if (isBootConfig(stored) && stored.bootId === fromArg.bootId && stored.rev > fromArg.rev) {
      return { ...stored }
    }
  } catch {
    // Ignore unavailable or malformed sessionStorage.
  }

  return { ...fromArg }
}

const readSessionStorage = (): Storage | null => {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

let state: PreloadBootConfig = resolveInitialBootConfig(process.argv, readSessionStorage())

function persistState(next: PreloadBootConfig): void {
  const storage = readSessionStorage()

  if (!storage || !next.bootId) return
  try {
    storage.setItem(BOOT_CONFIG_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

ipcRenderer.on('app:bootConfigUpdated', (_event: unknown, next: unknown) => {
  if (!isBootConfig(next)) return
  if (next.bootId === state.bootId && next.rev < state.rev) return
  state = { ...next }
  persistState(state)
})

ipcRenderer.on('diagnostics:changed', (_event: unknown, sendUsage: unknown) => {
  if (typeof sendUsage !== 'boolean') return
  state = { ...state, sendUsageData: sendUsage }
  persistState(state)
})

export const getBootApiUrl = (): string => state.apiUrl
export const getBootSendDiagnostics = (): boolean => state.sendDiagnostics
export const getBootSendUsageData = (): boolean => state.sendUsageData
