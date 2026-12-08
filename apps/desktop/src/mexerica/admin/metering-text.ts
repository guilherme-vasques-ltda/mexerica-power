import { adminNumber, adminText } from './text.ts'

import type { AdminTextKey } from './text.ts'

const SERVICE_LABEL: Record<string, AdminTextKey> = {
  'mexerica-ai': 'serviceMexericaAi',
  'voice-live': 'serviceVoiceLive',
  transcription: 'serviceTranscription',
  translation: 'serviceTranslation',
  'web-search': 'serviceWebSearch',
  jev: 'serviceJev',
  image: 'serviceImage',
}

/** A metered service's name; one this app does not know yet shows as the server sent it. */
export const serviceLabel = (service: string) => {
  const key = SERVICE_LABEL[service]

  return key ? adminText(key) : service
}

/** A use's units in words: tokens in and out, seconds as minutes, characters. */
export function unitsLabel(units: Record<string, number>): string {
  const parts: string[] = []

  for (const [unit, count] of Object.entries(units)) {
    if (unit === 'inputTokens') parts.push(`${adminText('tokensIn')}: ${adminNumber(count)}`)
    else if (unit === 'outputTokens') parts.push(`${adminText('tokensOut')}: ${adminNumber(count)}`)
    else if (unit === 'seconds')
      parts.push(`${adminText('unitSeconds')}: ${adminNumber(Math.round(count / 6) / 10)}`)
    else if (unit === 'chars') parts.push(`${adminText('unitChars')}: ${adminNumber(count)}`)
    else parts.push(`${unit}: ${adminNumber(count)}`)
  }

  return parts.join(' · ')
}
