export const modelCatalog = (dictation: boolean) => ({
  version: 1,
  tts: [
    {
      provider: 'openrouter',
      model: 'Qwen Voice',
      voices: ['Cherry', 'Serena'],
      funding: 'personal',
    },
    {
      provider: 'openrouter',
      model: 'Qwen Voice Plus',
      voices: ['Cherry', 'Serena'],
      funding: 'personal',
    },
    { provider: 'elevenlabs', model: 'eleven_v4', accountVoices: true, funding: 'personal' },
  ],
  stt: [
    { provider: 'openai', model: 'gpt-transcribe', funding: 'personal' },
    { provider: 'vercel', model: 'Whisper Large', funding: 'personal' },
    { provider: 'vercel', model: 'Whisper Turbo', funding: 'personal' },
    ...(dictation ? [{ provider: 'meta', model: 'Muse', funding: 'personal' }] : []),
  ],
})

export const modelKeys = [
  { provider: 'openrouter', last4: 'f3x7', status: 'ok', checkedAt: '2026-12-01T00:00:00Z' },
  { provider: 'vercel', last4: 'f4x7', status: 'ok', checkedAt: '2026-12-01T00:00:00Z' },
]
