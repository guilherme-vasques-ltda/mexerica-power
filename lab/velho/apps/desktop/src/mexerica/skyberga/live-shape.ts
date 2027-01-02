// Reads the Live choices main sends with the Skyberga settings. Copies only recognized fields.
import { isLiveCapCents, isLiveConfig } from '../../../../../packages/skyberga/src/v1.4.ts'

import type { SkybergaSettingsState } from './bridge.ts'

export const LIVE = ['liveConfig', 'liveConsent', 'liveCapCents', 'windowsLive'] as const
type Live = Pick<SkybergaSettingsState, (typeof LIVE)[number]>

/** Live choices named by main, or undefined when invalid or missing a config for consent. */
export function readLive(value: Record<string, unknown>): Live | undefined {
  const live: Live = {}

  if (Object.hasOwn(value, 'windowsLive')) {
    if (typeof value.windowsLive !== 'boolean') return undefined
    live.windowsLive = value.windowsLive
  }
  if (Object.hasOwn(value, 'liveConfig')) {
    const config = value.liveConfig

    if (config !== null && !isLiveConfig(config)) return undefined
    live.liveConfig = config === null ? null : { ...config }
  }
  if (Object.hasOwn(value, 'liveConsent')) {
    if (typeof value.liveConsent !== 'boolean') return undefined
    live.liveConsent = value.liveConsent
  }
  if (Object.hasOwn(value, 'liveCapCents')) {
    if (!isLiveCapCents(value.liveCapCents)) return undefined
    live.liveCapCents = value.liveCapCents
  }

  return live.liveConsent === true && !live.liveConfig ? undefined : live
}
