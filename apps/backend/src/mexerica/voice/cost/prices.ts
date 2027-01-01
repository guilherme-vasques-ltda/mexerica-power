// The providers' public list prices for the voice uses Mexerica counts, each with the page it was
// read on and the day. Only third-party list prices, in USD as published: never a price of ours.
// The calculator table only covers seconds and characters. Google reading aloud can be
// estimated separately with the token counts reported for the actual request.

/** The blocks of Settings > Voice that spend on the person's own key. */
export const COST_BLOCKS = [
  'dictation',
  'readAloud',
  'live',
  'transcription',
  'audioTools',
] as const
export type CostBlock = (typeof COST_BLOCKS)[number]

/** What one unit is: a minute or an hour of audio, or a thousand or a million characters. */
export type PriceUnit = 'minute' | 'hour' | 'kchars' | 'mchars'

export type VoicePrice = {
  block: Exclude<CostBlock, 'audioTools'>
  provider: string
  /** The model ids this price covers; any model of the provider in the block when absent. */
  models?: readonly string[]
  usd: number
  unit: PriceUnit
  /** A call's price while both sides speak, the highest the provider lists: shown as "up to". */
  upTo?: true
  /** The day the price was read on the source, YYYY-MM-DD. */
  checkedAt: string
  source: string
}

/** The date of the newest check; the apps show it beside every estimate. */
export const PRICES_CHECKED_AT = '2026-12-31'

const OPENAI = 'https://developers.openai.com/api/docs/pricing'
const GEMINI_LIVE = 'https://aistudio.google.com/docs/pricing'
const ELEVENLABS = 'https://elevenlabs.io/pricing/api'
const XAI = 'https://docs.grok.com/developers/pricing'
const DEEPGRAM = 'https://deepgram.com/pricing'
const MUSE = 'https://dev.meta.ai/docs/pricing-rate-limits'
const MAMUTE = 'https://mamutecloud.com/transcription'
const QWEN = 'https://docs.qwencloud.com/developer-guides/getting-started/model-prices'
const day = '2026-12-19'
const gatewayDay = '2026-12-20'

const gatewayPrice = (
  block: VoicePrice['block'],
  provider: 'openrouter' | 'vercel',
  model: string,
  usd: number,
  unit: PriceUnit,
): VoicePrice => ({
  block,
  provider,
  models: [model],
  usd,
  unit,
  checkedAt: gatewayDay,
  source: `${provider === 'openrouter' ? 'https://openrouter.ai/' : 'https://vercel.com/ai-gateway/models/'}${model}`,
})

export const VOICE_PRICES: readonly VoicePrice[] = [
  {
    block: 'dictation',
    provider: 'openai',
    models: ['gpt-transcribe'],
    usd: 0.0045,
    unit: 'minute',
    checkedAt: day,
    source: OPENAI,
  },
  // Google publishes this per-minute rate itself, as an estimate of its per-token price.
  {
    block: 'dictation',
    provider: 'google',
    models: ['gemini-3.5-transcribe'],
    usd: 0.005,
    unit: 'minute',
    checkedAt: day,
    source: 'https://aistudio.google.com/docs/models/gemini-3.5-transcribe',
  },
  { block: 'dictation', provider: 'xai', usd: 0.1, unit: 'hour', checkedAt: day, source: XAI },
  // Nova-3 finds the language itself: the multilingual rate, the higher of the two.
  {
    block: 'dictation',
    provider: 'deepgram',
    models: ['nova-3'],
    usd: 0.0058,
    unit: 'minute',
    checkedAt: day,
    source: DEEPGRAM,
  },
  {
    block: 'dictation',
    provider: 'elevenlabs',
    models: ['scribe_v3', 'scribe_v2'],
    usd: 0.2,
    unit: 'hour',
    checkedAt: gatewayDay,
    source: ELEVENLABS,
  },
  { block: 'dictation', provider: 'meta', usd: 0.18, unit: 'hour', checkedAt: day, source: MUSE },
  // Billed for the whole recording, silence included; the rate of its Singapore region.
  {
    block: 'dictation',
    provider: 'qwen',
    models: ['qwen-audio-4-asr'],
    usd: 0.0018,
    unit: 'minute',
    checkedAt: PRICES_CHECKED_AT,
    source: QWEN,
  },
  {
    block: 'readAloud',
    provider: 'qwen',
    models: ['qwen-audio-4-tts'],
    usd: 20,
    unit: 'mchars',
    checkedAt: PRICES_CHECKED_AT,
    source: QWEN,
  },
  { block: 'readAloud', provider: 'xai', usd: 15, unit: 'mchars', checkedAt: day, source: XAI },
  {
    block: 'readAloud',
    provider: 'elevenlabs',
    models: ['eleven_v4'],
    usd: 0.08,
    unit: 'kchars',
    checkedAt: day,
    source: ELEVENLABS,
  },
  {
    block: 'readAloud',
    provider: 'deepgram',
    models: ['aura-2'],
    usd: 0.03,
    unit: 'kchars',
    checkedAt: gatewayDay,
    source: DEEPGRAM,
  },
  {
    block: 'readAloud',
    provider: 'deepgram',
    models: ['flux-tts'],
    usd: 0.045,
    unit: 'kchars',
    checkedAt: gatewayDay,
    source: DEEPGRAM,
  },
  gatewayPrice('readAloud', 'openrouter', 'qwen/qwen-audio-3.1-tts-plus', 30, 'mchars'),
  gatewayPrice('readAloud', 'openrouter', 'qwen/qwen3-tts-1.7b', 20, 'mchars'),
  gatewayPrice('readAloud', 'openrouter', 'elevenlabs/eleven-v4', 80, 'mchars'),
  gatewayPrice('readAloud', 'openrouter', 'elevenlabs/eleven-v4-turbo', 40, 'mchars'),
  gatewayPrice('dictation', 'openrouter', 'openai/gpt-transcribe', 0.0045, 'minute'),
  gatewayPrice('dictation', 'openrouter', 'qwen/qwen3-asr-1.7b', 0.00048, 'minute'),
  gatewayPrice('dictation', 'openrouter', 'deepgram/nova-3', 0.00522, 'minute'),
  gatewayPrice('dictation', 'openrouter', 'elevenlabs/scribe-v2', 0.0045, 'minute'),
  gatewayPrice('readAloud', 'vercel', 'elevenlabs/eleven-v4', 80, 'mchars'),
  gatewayPrice('readAloud', 'vercel', 'elevenlabs/eleven-v4-turbo', 40, 'mchars'),
  gatewayPrice('dictation', 'vercel', 'openai/gpt-transcribe', 0.27, 'hour'),
  gatewayPrice('dictation', 'vercel', 'elevenlabs/scribe-v2', 0.22, 'hour'),
  gatewayPrice('dictation', 'vercel', 'microsoft/mai-transcribe-2', 0.1, 'hour'),
  {
    block: 'readAloud',
    provider: 'elevenlabs',
    models: ['eleven_v4_turbo'],
    usd: 0.04,
    unit: 'kchars',
    checkedAt: day,
    source: ELEVENLABS,
  },
  {
    block: 'live',
    provider: 'openai',
    models: ['gpt-live-1.2', 'gpt-live-1.1', 'gpt-live-1'],
    usd: 0.05,
    unit: 'minute',
    upTo: true,
    checkedAt: day,
    source: OPENAI,
  },
  // Audio in ($0.005/min) and out ($0.018/min) added, as if both sides spoke the whole call.
  {
    block: 'live',
    provider: 'google',
    models: ['gemini-live-1', 'gemini-4-live', 'gemini-3.8-live'],
    usd: 0.023,
    unit: 'minute',
    upTo: true,
    checkedAt: day,
    source: GEMINI_LIVE,
  },
  {
    block: 'transcription',
    provider: 'mamute',
    usd: 0.02,
    unit: 'hour',
    checkedAt: day,
    source: MAMUTE,
  },
  {
    block: 'transcription',
    provider: 'deepgram',
    usd: 0.0058,
    unit: 'minute',
    checkedAt: day,
    source: DEEPGRAM,
  },
]

const PER: Record<PriceUnit, number> = { minute: 60, hour: 3600, kchars: 1000, mchars: 1_000_000 }

/** USD for one second or one character, the units the record counts. */
export const pricePerUnit = (price: Pick<VoicePrice, 'usd' | 'unit'>) => price.usd / PER[price.unit]

const GOOGLE_SPEECH_AUDIO_USD = new Map([
  ['gemini-3.8-flash-tts', 9],
  ['gemini-3.8-flash-lite-tts', 6],
])

/** Standard rates per million tokens: https://aistudio.google.com/docs/pricing. */
export function googleSpeechCostUsd(
  month: string,
  model: string | null,
  { input, output }: { input: number; output: number },
): number | null {
  const audio = GOOGLE_SPEECH_AUDIO_USD.get(model ?? '')

  if (audio === undefined) return null
  const scale = month >= '2027-01' ? 2 : 1

  return ((input * 0.5 + output * audio) * scale) / 1_000_000
}

/** The row that prices a use, or null when the provider publishes none for it. */
export function priceFor(
  block: CostBlock,
  provider: string,
  model: string | null,
): VoicePrice | null {
  return (
    VOICE_PRICES.find(
      (row) =>
        row.block === block &&
        row.provider === provider &&
        (!row.models || (model !== null && row.models.includes(model))),
    ) ?? null
  )
}
