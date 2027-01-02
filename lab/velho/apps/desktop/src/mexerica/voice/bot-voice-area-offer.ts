import {
  areaObject,
  readProvider,
  TUNING_NUMBERS,
  VOICE_PACES,
  VOICE_TONES,
  voiceModel,
} from '../../../shared/mexerica/voice/bot-voice-areas.ts'

import type { CloudRead, ReadTuning } from '../../../shared/mexerica/voice/bot-voice-areas.ts'

type Control = { min: number; max: number; step: number } | { values: string[] }
export type ModelControls = {
  provider: CloudRead['provider']
  model?: string | null
  controls: Partial<Record<keyof ReadTuning, Control>>
}
export type BotVoiceAreasOffer = {
  version: 1
  maxBots: 50
  dictationModels?: Record<string, string>
  tools?: { translation: boolean }
  tuning: { readAloud: ModelControls[]; live: ModelControls[] }
}

function modelControls(input: unknown): ModelControls[] {
  if (!Array.isArray(input)) return []

  return input.flatMap((entry) => {
    const fields = areaObject(entry)
    const provider = readProvider(fields.provider)
    const model = voiceModel(fields.model)

    if (!provider || (fields.model !== undefined && model === undefined)) return []
    const offered = areaObject(fields.controls)
    const controls: ModelControls['controls'] = {}

    for (const key of TUNING_NUMBERS) {
      const { min, max, step } = areaObject(offered[key])

      if (
        typeof min === 'number' &&
        typeof max === 'number' &&
        typeof step === 'number' &&
        [min, max, step].every(Number.isFinite) &&
        min < max &&
        step > 0
      )
        controls[key] = { min, max, step }
    }
    for (const key of ['tone', 'pace'] as const) {
      const { values } = areaObject(offered[key])
      const known = key === 'tone' ? VOICE_TONES : VOICE_PACES

      if (Array.isArray(values)) {
        const allowed = known.filter((value) => values.includes(value))

        if (allowed.length) controls[key] = { values: allowed }
      }
    }

    return [{ provider, ...(model !== undefined && { model }), controls }]
  })
}

export function parseBotVoiceAreas(input: unknown): BotVoiceAreasOffer | undefined {
  const { version, maxBots, tools, tuning, dictationModels } = areaObject(input)

  if (version !== 1 || maxBots !== 50) return undefined
  const { translation } = areaObject(tools)
  const offers = areaObject(tuning)
  const models = Object.fromEntries(
    Object.entries(areaObject(dictationModels)).flatMap(([provider, model]) => {
      const id = voiceModel(model)

      return id && /^[a-z0-9._-]+$/iu.test(id) ? [[provider, id]] : []
    }),
  )

  return {
    version,
    maxBots,
    ...(Object.keys(models).length > 0 && { dictationModels: models }),
    ...(typeof translation === 'boolean' && { tools: { translation } }),
    tuning: { readAloud: modelControls(offers.readAloud), live: modelControls(offers.live) },
  }
}

export const controlsFor = (
  offers: ModelControls[],
  provider: CloudRead['provider'],
  model: string | null,
) =>
  offers.find((entry) => entry.provider === provider && entry.model === model)?.controls ??
  offers.find((entry) => entry.provider === provider && entry.model === undefined)?.controls
