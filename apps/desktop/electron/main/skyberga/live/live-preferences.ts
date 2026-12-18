// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { effectiveQuickSettings, sameLiveConfig } from '../../mexerica/skyberga/settings-wire.ts'
import type { createDesktopSession } from '../../mexerica/skyberga/desktop-session.ts'

type Values = ReturnType<NonNullable<ReturnType<typeof createDesktopSession>>['values']>

export function permitsLive(config: unknown, prefs: Values) {
  return (
    prefs.enabled &&
    prefs.liveConsent === true &&
    sameLiveConfig(config, prefs.liveConfig) &&
    !effectiveQuickSettings(prefs).voiceLocalOnly
  )
}
