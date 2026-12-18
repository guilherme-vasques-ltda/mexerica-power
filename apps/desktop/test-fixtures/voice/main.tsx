// Settings > Voice with made-up data, for screenshots: vite --config vite.voice-preview.config.mjs
// ?theme=dark, ?lang=en, ?relay=1 (a server that carries live calls with OpenAI, its default), ?v1=1 (the earlier screen),
// ?eleven=1 (reading aloud with Google, Grok and ElevenLabs, with the account's own voices).
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const eleven = Boolean(params.get('eleven'))
const readers = ['google', 'xai', 'elevenlabs']

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)
if (eleven) localStorage.setItem('mexerica.voice.readAloud.u1', 'elevenlabs')

const voice = {
  version: 1,
  call: [],
  keys: eleven ? ['openai', ...readers] : ['openai', 'google', 'xai'],
  realtime: [],
  stt: ['openai', 'google', 'xai'],
  speechVoices: eleven ? readers : [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
  ...(params.get('v1') ? {} : { settingsV2: true }),
  tts: eleven ? readers : ['openai'],
  botVoice: 1,
  ...(params.get('relay')
    ? {
        relay: {
          protocol: 1,
          providers: ['openai'],
          audio: ['pcm16'],
          maxCallSeconds: 1800,
          silenceChoices: [30, 60, 120],
        },
      }
    : {}),
}
const known: Record<string, (...args: unknown[]) => unknown> = {
  apiUrlSync: () => 'https://voz.exemplo.test',
  mexericaVoiceCapabilities: () => voice,
  mexericaVoiceKeys: () => [
    { provider: 'openai', last4: 'f1x7', status: 'ok', checkedAt: '2026-12-01T00:00:00Z' },
    ...(eleven
      ? [{ provider: 'elevenlabs', last4: 'k9q2', status: 'ok', checkedAt: '2026-12-01T00:00:00Z' }]
      : []),
  ],
  mexericaSpeechVoices: () => ({
    google: { models: [], voices: ['Kore', 'Puck'], chosen: { model: null, voice: 'Kore' } },
    xai: { models: [], voices: ['eve', 'ara'], chosen: { model: null, voice: 'eve' } },
    elevenlabs: {
      models: ['eleven_v4_turbo', 'eleven_v4'],
      voices: ['FixtureVoice0001', 'FixtureVoice0002'],
      labels: { FixtureVoice0001: 'Narradora calma', FixtureVoice0002: 'Voz do suporte' },
      chosen: { model: 'eleven_v4_turbo', voice: 'FixtureVoice0001' },
    },
  }),
  mexericaTranscriptionCapabilities: () => ({
    version: 1,
    personalKey: true,
    managed: true,
    overage: false,
  }),
  mexericaTranscriptionKeys: () => [],
  mexericaBotVoice: () => ({
    voice: params.get('own')
      ? {
          mode: 'custom',
          speaks: true,
          readAloud: eleven
            ? { provider: 'elevenlabs', model: 'eleven_v4_turbo', voice: 'FixtureVoice0002' }
            : { provider: 'device' },
          live: params.get('relay')
            ? { enabled: true, provider: 'openai', voice: 'marin' }
            : { enabled: false },
        }
      : { mode: 'default', speaks: params.get('mute') ? false : true },
    badge: params.get('mute') ? 'none' : params.get('relay') ? 'live' : 'read-aloud',
  }),
  mexericaTranscriptionUsage: () => ({
    month: '2026-12',
    usedMinutes: 252,
    reservedMinutes: 0,
    limitMinutes: 600,
    exceeded: false,
  }),
  mexericaLiveCallOptions: (provider: unknown) => ({
    provider,
    models:
      provider === 'google' ? ['gemini-live-1', 'gemini-4-live'] : ['gpt-live-1.2', 'gpt-live-1.1'],
    defaultModel: provider === 'google' ? 'gemini-live-1' : 'gpt-live-1.2',
    voices: provider === 'google' ? ['Kore', 'Puck'] : ['marin', 'cedar'],
    defaultVoice: provider === 'google' ? 'Kore' : 'marin',
  }),
}
const api = new Proxy(known, {
  get: (target, key: string) =>
    key === 'apiUrlSync'
      ? target[key]
      : (...args: unknown[]) => Promise.resolve(target[key]?.(...args) ?? null),
})

Object.assign(window, { api })
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
document.documentElement.setAttribute('data-mexerica-style', 'classic')
const { queryClient } = await import('../../src/lib/query/client')
const { VoiceSettingsSection } = await import('../../src/mexerica/voice/VoiceSettingsSection')
const { BotVoiceSection } = await import('../../src/mexerica/voice/BotVoiceSection')
const { BotVoiceBadge } = await import('../../src/mexerica/voice/BotVoiceBadge')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <div className="flex min-h-screen bg-appBg text-main">
        <main className="m-2 flex-1 rounded-2xl border border-main bg-main">
          <div className="mx-auto max-w-2xl px-8 py-10">
            {params.get('bot') ? (
              <CurrentUserContext.Provider value={{ id: 'u1' } as never}>
                <ul className="mb-6 space-y-2 text-[13px]">
                  {(
                    [
                      ['Bot de Suporte', 'live'],
                      ['Bot de Notas', 'read-aloud'],
                      ['Bot de Relatórios', 'none'],
                    ] as const
                  ).map(([name, badge]) => (
                    <li
                      key={name}
                      className="flex items-center justify-between rounded-xl border border-main px-4 py-3"
                    >
                      <span>{name}</span>
                      <BotVoiceBadge badge={badge} />
                    </li>
                  ))}
                </ul>
                <BotVoiceSection teamId="t1" bot="b1" owned />
              </CurrentUserContext.Provider>
            ) : (
              <VoiceSettingsSection userId="u1" />
            )}
          </div>
        </main>
      </div>
    </ToastProvider>
  </QueryClientProvider>,
)
