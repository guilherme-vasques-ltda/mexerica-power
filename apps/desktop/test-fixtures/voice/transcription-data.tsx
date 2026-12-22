export function transcriptionHandlers(params: URLSearchParams, areas: boolean) {
  const dictationState = {
    enabled: params.get('dictate') !== 'off',
    shortcut: 'CommandOrControl+Alt+Shift+D',
  }
  const showOnScreenState = { enabled: true, shortcut: 'CommandOrControl+Alt+Shift+S' }
  const transcription = {
    provider: params.get('deepgram') ? 'deepgram' : 'mamute',
    sources: {
      whatsapp: !areas,
      files: true,
      meetings: !areas && params.get('meetings') !== 'off',
    },
  }

  return {
    showOnScreenGetState: () => showOnScreenState,
    showOnScreenConfigure: (patch: unknown) => {
      Object.assign(showOnScreenState, patch)

      return { ok: true, state: showOnScreenState }
    },
    globalDictationGetState: () => dictationState,
    globalDictationConfigure: (patch: unknown) => {
      Object.assign(dictationState, patch)

      return { ok: true, state: dictationState }
    },
    mexericaTranscriptionCapabilities: () => ({
      version: 1,
      personalKey: true,
      managed: true,
      overage: false,
      choice: { providers: ['mamute', 'deepgram'], sources: ['whatsapp', 'files', 'meetings'] },
    }),
    mexericaTranscriptionKeys: () => [
      ...(params.get('deepgram') === 'saved'
        ? [{ provider: 'deepgram', last4: 'k9Q2', status: 'ok', checkedAt: '2026-12-18T12:00:00Z' }]
        : []),
      ...(areas
        ? [{ provider: 'mamute', last4: 'f3x7', status: 'ok', checkedAt: '2026-12-01T00:00:00Z' }]
        : []),
    ],
    mexericaTranscriptionPreference: () => ({
      preference: transcription,
      providers: ['mamute', 'deepgram'],
    }),
    mexericaSaveTranscriptionPreference: (change: unknown) => {
      const next = change as { provider?: string; sources?: Partial<typeof transcription.sources> }

      if (next.provider) transcription.provider = next.provider
      Object.assign(transcription.sources, next.sources)

      return {
        preference: { ...transcription, sources: { ...transcription.sources } },
        providers: ['mamute', 'deepgram'],
      }
    },
    mexericaTranscriptionUsage: () => ({
      month: '2026-12',
      usedMinutes: 252,
      reservedMinutes: 0,
      limitMinutes: 600,
      exceeded: false,
    }),
  }
}
