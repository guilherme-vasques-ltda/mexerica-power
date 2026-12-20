// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BrowserWindow, desktopCapturer } from 'electron'

import { PAYMENT_NAMES } from '../skyberga/payment-surfaces.ts'
import { bank, matchesProtectedApp, normalize, systemApps } from '../skyberga/surface-policy.ts'

export const PROTECTED_WINDOW_NAMES: readonly string[] = Object.freeze([
  ...PAYMENT_NAMES,
  ...systemApps,
])

export type SourceCandidate = { id: string; name?: string }

const wordMatch = (name: string, entry: string) => {
  const key = normalize(entry)

  if (!key) return false
  const hay = normalize(name)

  if (hay === key || (key.length >= 5 && hay.includes(key))) return true
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'u').test(hay)
}

export function isProtectedWindowName(
  name: string,
  protectedNames: readonly string[] = PROTECTED_WINDOW_NAMES,
): boolean {
  const clean = name.trim()

  if (!clean) return false

  return (
    matchesProtectedApp(protectedNames, { appName: clean }) ||
    protectedNames.some((entry) => wordMatch(clean, entry)) ||
    bank.test(normalize(clean))
  )
}

export function eligibleSources<T extends SourceCandidate>(
  sources: readonly T[],
  {
    ownSourceIds,
    protectedNames = PROTECTED_WINDOW_NAMES,
  }: { ownSourceIds: readonly string[]; protectedNames?: readonly string[] },
): T[] {
  const own = new Set(ownSourceIds)

  return sources.filter((source) => {
    const name = source.name?.trim() ?? ''

    if (!name || own.has(source.id)) return false

    return !isProtectedWindowName(name, protectedNames)
  })
}

export type ListedWindow = {
  id: string
  name: string
  thumbnail: string
  appIcon: string | null
}

const ownSourceIds = () =>
  BrowserWindow.getAllWindows()
    .filter((win) => !win.isDestroyed())
    .map((win) => win.getMediaSourceId())

export async function listWindowSources(
  protectedNames: readonly string[] = PROTECTED_WINDOW_NAMES,
): Promise<ListedWindow[]> {
  const sources = await desktopCapturer.getSources({
    types: ['window'],
    thumbnailSize: { width: 320, height: 180 },
    fetchWindowIcons: true,
  })

  return eligibleSources(sources, { ownSourceIds: ownSourceIds(), protectedNames })
    .filter((source) => !source.thumbnail.isEmpty())
    .map((source) => ({
      id: source.id,
      name: source.name,
      thumbnail: source.thumbnail.toDataURL(),
      appIcon: source.appIcon && !source.appIcon.isEmpty() ? source.appIcon.toDataURL() : null,
    }))
}
