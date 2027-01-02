// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { effectiveQuickSettings, sameLiveConfig } from '../../mexerica/skyberga/settings-wire.ts'
import type { createDesktopSession } from '../../mexerica/skyberga/desktop-session.ts'

type Values = ReturnType<NonNullable<ReturnType<typeof createDesktopSession>>['values']>

export const windowsLive = () =>
  process.platform === 'win32' && process.env.MEXERICA_SKYBERGA_WINDOWS_LIVE === '1'

export function permitsLive(config: unknown, prefs: Values) {
  return (
    (process.platform !== 'win32' ||
      (windowsLive() && prefs.liveConfig?.credentialSource === 'cloud')) &&
    prefs.enabled &&
    prefs.liveConsent === true &&
    sameLiveConfig(config, prefs.liveConfig) &&
    !effectiveQuickSettings(prefs).voiceLocalOnly
  )
}
