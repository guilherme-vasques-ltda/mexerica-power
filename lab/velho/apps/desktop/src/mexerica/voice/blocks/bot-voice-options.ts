import { t } from '../../../i18n'
import { controlsFor } from '../bot-voice-area-offer'
import { VOICE_PROVIDER_INFO } from '../providers'

import type {
  CloudRead,
  Live,
  Pace,
  ReadAloud,
  ReadTuning,
} from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { BotVoiceAreasOffer, ModelControls } from '../bot-voice-area-offer'
import type { VoiceCapabilities, VoiceKey } from '../contract'
import type { ReactNode } from 'react'

export type ChoiceProps = {
  userId: string
  voice: VoiceCapabilities
  offer: BotVoiceAreasOffer
  keys: VoiceKey[] | undefined
  busy: boolean
  portrait: ReactNode
}

export const paceLabel = (pace: Pace) =>
  ({
    slow: t('Slow'),
    normal: t('Normal'),
    fast: t('Fast'),
  })[pace]

const knownDirection = (controls: ModelControls['controls'], choice: ReadTuning) => ({
  ...(controls.tone &&
    'values' in controls.tone &&
    choice.tone &&
    controls.tone.values.includes(choice.tone) && { tone: choice.tone }),
  ...(controls.pace &&
    'values' in controls.pace &&
    choice.pace &&
    controls.pace.values.includes(choice.pace) && { pace: choice.pace }),
})

export function advertisedRead(offer: BotVoiceAreasOffer, choice: CloudRead): CloudRead {
  const controls = controlsFor(offer.tuning.readAloud, choice.provider, choice.model) ?? {}
  const { tuning, ...base } = choice

  if (!tuning) return base
  const next: ReadTuning = knownDirection(controls, tuning)

  for (const key of ['speed', 'stability', 'similarity', 'styleExaggeration'] as const) {
    const value = tuning[key]
    const control = controls[key]

    if (
      value !== undefined &&
      control &&
      'min' in control &&
      value >= control.min &&
      value <= control.max
    )
      next[key] = value
  }

  return { ...base, ...(Object.keys(next).length > 0 && { tuning: next }) }
}

export function advertisedLive(
  offer: BotVoiceAreasOffer,
  choice: NonNullable<Live['choice']>,
): NonNullable<Live['choice']> {
  const controls = controlsFor(offer.tuning.live, choice.provider, choice.model) ?? {}
  const { tone, pace, ...base } = choice

  return { ...base, ...knownDirection(controls, { tone, pace }) }
}

export function advertisedReadValue(offer: BotVoiceAreasOffer, value: ReadAloud): ReadAloud {
  return value.choice && value.choice.provider !== 'device'
    ? { ...value, choice: advertisedRead(offer, value.choice) }
    : value
}

export function advertisedLiveValue(
  offer: BotVoiceAreasOffer,
  voice: VoiceCapabilities,
  value: Live,
): Live {
  const { choice, silenceSeconds, ...rest } = value

  return {
    ...rest,
    choice: choice ? advertisedLive(offer, choice) : null,
    ...(silenceSeconds &&
      voice.relay?.silenceChoices.includes(silenceSeconds) && { silenceSeconds }),
  }
}

export const accountOption = () => ({ value: '', label: t('Use my usual voice') })
export const service = (value: CloudRead['provider']) => ({
  value,
  label: VOICE_PROVIDER_INFO[value].name,
})
