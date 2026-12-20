// Made-up voice use and prices for the cost lines, card and calculator in the voice preview.

export const block = (fields: object = {}) => ({
  seconds: 0,
  chars: 0,
  uses: 0,
  estimateUsd: null,
  ...fields,
})
export const costMonth = {
  month: '2026-12',
  checkedAt: '2026-12-19',
  blocks: {
    dictation: block({ seconds: 2_520, uses: 64, estimateUsd: 0.189 }),
    readAloud: block({ chars: 84_000, uses: 41, estimateUsd: 6.72 }),
    live: block({ seconds: 1_080, uses: 3, estimateUsd: 0.9, upTo: true }),
    transcription: block({ seconds: 15_120, uses: 12, estimateUsd: 0.084 }),
    audioTools: block({ uses: 17 }),
  },
  estimateUsd: 7.893,
}
export const costPrices = [
  ['dictation', 'openai', ['gpt-transcribe'], 0.0045, 'minute'],
  ['readAloud', 'elevenlabs', ['eleven_v4_turbo'], 0.04, 'kchars'],
  ['readAloud', 'xai', undefined, 15, 'mchars'],
  ['live', 'openai', undefined, 0.05, 'minute'],
  ['transcription', 'mamute', undefined, 0.02, 'hour'],
].map(([block, provider, models, usd, unit]) => ({
  block,
  provider,
  ...(models ? { models } : {}),
  usd,
  unit,
  ...(block === 'live' ? { upTo: true } : {}),
  checkedAt: '2026-12-19',
  source: 'https://example.test/pricing',
}))
