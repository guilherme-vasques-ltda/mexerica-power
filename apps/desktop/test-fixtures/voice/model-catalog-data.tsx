export const modelCatalog = (dictation: boolean) => ({
  version: 1,
  dictationModels: { server: 'gpt-transcribe', openai: 'gpt-transcribe' },
  tts: [
    {
      provider: 'openrouter',
      model: 'qwen/qwen-audio-3.1-tts-plus',
      voices: ['xunanchuan_v3.1', 'longanlingxin_v3.1'],
      funding: 'personal',
    },
    {
      provider: 'openrouter',
      model: 'qwen/qwen-audio-3.1-tts-flash',
      voices: ['qwen-audio-3.1-tts-flash-aurora_pt_br', 'qwen-audio-3.1-tts-flash-farol_pt'],
      funding: 'personal',
    },
    { provider: 'elevenlabs', model: 'eleven_v4_turbo', accountVoices: true, funding: 'personal' },
    { provider: 'elevenlabs', model: 'eleven_v4', accountVoices: true, funding: 'personal' },
    {
      provider: 'openai',
      model: 'gpt-4o-mini-tts',
      voices: ['alloy', 'nova'],
      funding: 'personal',
      availableUntil: '2027-01-06T00:00:00.000Z',
    },
    {
      provider: 'vercel',
      model: 'google/gemini-3.8-flash-tts',
      voices: ['Kore', 'Aoede'],
      funding: 'personal',
    },
  ],
  stt: [
    { provider: 'openai', model: 'gpt-transcribe', funding: 'personal' },
    { provider: 'vercel', model: 'openai/gpt-transcribe', funding: 'personal' },
    { provider: 'vercel', model: 'elevenlabs/scribe-v2', funding: 'personal' },
    { provider: 'openrouter', model: 'deepgram/nova-3', funding: 'personal' },
    ...(dictation
      ? [{ provider: 'meta', model: 'muse-voice-transcribe-1.0', funding: 'personal' }]
      : []),
  ],
})

export const modelKeys = [
  { provider: 'openrouter', last4: 'f3x7', status: 'ok', checkedAt: '2026-12-01T00:00:00Z' },
  { provider: 'vercel', last4: 'f4x7', status: 'ok', checkedAt: '2026-12-01T00:00:00Z' },
]
