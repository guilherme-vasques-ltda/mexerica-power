// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Windows and apps that no picture of the screen may include.
import { isOwnApp } from '../../../mexerica/own-desktop.ts'
import { PAYMENT_BUNDLES, PAYMENT_NAMES } from '../skyberga/payment-surfaces.ts'
import { bank, matchesProtectedApp, normalize, systemApps } from '../skyberga/surface-policy.ts'

export const PROTECTED_WINDOW_NAMES: readonly string[] = Object.freeze([
  ...PAYMENT_NAMES,
  ...systemApps,
])

export type UserProtectedApp = { bundleId: string; name: string }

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

export function isProtectedSurface(
  surface: { bundleId: string; appName: string; appPid: number; windowTitle: string },
  userApps: readonly UserProtectedApp[] = [],
): boolean {
  return (
    userApps.some((app) => app.bundleId === surface.bundleId) ||
    isOwnApp({ pid: surface.appPid, bundleId: surface.bundleId, name: surface.appName }) ||
    PAYMENT_BUNDLES.some(
      (bundle) => surface.bundleId === bundle || surface.bundleId.startsWith(`${bundle}.`),
    ) ||
    matchesProtectedApp(systemApps, surface) ||
    isProtectedWindowName(surface.appName) ||
    isProtectedWindowName(surface.windowTitle)
  )
}
