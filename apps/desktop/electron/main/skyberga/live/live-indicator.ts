// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { formatAired, formatUsd } from '../../../../../../packages/skyberga/src/v1.4.ts'

import { LIVE_INDICATOR_COPY } from './live-indicator-copy.ts'

import type { LiveProvider, LiveSnapshot } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { Locale } from './live-indicator-copy.ts'

const fillText = (text: string, vars: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => vars[key] ?? match)

export const LIVE_PROVIDER_NAMES: Record<LiveProvider, string> = {
  gemini_live: 'Gemini Live',
  openai_realtime: 'OpenAI Realtime',
  gemini_duplex: 'Gemini Live Duplex',
  openai_live: 'GPT-Live 1.2',
}

export type IndicatorView = { title: string; sending: string; meter: string | null; stop: string }

/**
 * What the menu bar says while Live sends something, outside the panel, or null when nothing is
 * being sent. It reads the same snapshot as the panel: shown only while the microphone or the
 * screen is actually on the air.
 */
export function liveIndicator(snapshot: LiveSnapshot | null, locale: Locale): IndicatorView | null {
  const broadcast = snapshot?.broadcast

  if (!snapshot?.config || !broadcast?.active || !(broadcast.micLive || broadcast.screenLive))
    return null
  const words = LIVE_INDICATOR_COPY[locale]
  const provider = LIVE_PROVIDER_NAMES[snapshot.config.provider]
  const sending =
    broadcast.micLive && broadcast.screenLive
      ? words.both
      : broadcast.micLive
        ? words.mic
        : words.screen
  const time = formatAired(broadcast.liveMs ?? 0)
  const meter =
    broadcast.spentMicroUsd === undefined || !broadcast.capMicroUsd
      ? null
      : fillText(words.meter, {
          time,
          spent: formatUsd(broadcast.spentMicroUsd, locale),
          cap: formatUsd(broadcast.capMicroUsd, locale),
        })

  return {
    title: `● ${words.live} ${time}`,
    sending: fillText(sending, { provider }),
    meter,
    stop: words.stop,
  }
}
