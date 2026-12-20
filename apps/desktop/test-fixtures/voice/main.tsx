// Settings > Voice with made-up data, for screenshots: vite --config vite.voice-preview.config.mjs
// ?theme=dark, ?lang=en, ?relay=1 (a server that carries live calls with OpenAI, its default), ?v1=1 (the earlier screen),
// ?eleven=1 (reading aloud with Google, Grok and ElevenLabs, with the account's own voices),
// ?audio=on|off|some|connect (audio tools for Bots: in use for all, off, for some Bots, key missing).
// ?dictation=1 (dictation also with Deepgram, ElevenLabs and Muse; ?muse=accepted after the notice).
// ?cap=10|5 (the month's cost with a cap near or reached; none by default), ?cost=off (a server before it).
// ?panel=narrow|wide (a Bot's settings in the chat's side panel, 304 or 440 px wide).
// ?dictate=off (dictation in other apps turned off; on by default).
import '@fontsource-variable/nunito'

import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { areaOffer, botAreaHandlers } from './areas-data'
import { block, costMonth, costPrices } from './cost-data'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const eleven = Boolean(params.get('eleven'))
const readers = ['google', 'xai', 'elevenlabs']
const audio = params.get('audio')
const dictation = Boolean(params.get('dictation'))
const areas = Boolean(params.get('areas') && !params.get('v1'))
const elevenKey = eleven || dictation || (audio !== null && audio !== 'connect')
const audioChoice = {
  enabled: audio === 'on' || audio === 'some',
  tools: ['speech', 'sound_effects', 'clean_audio'],
  skill: true,
  bots: audio === 'some' ? { mode: 'some', ids: ['b1', 'b3'] } : { mode: 'all', except: [] },
}
const capUsd = params.get('cap') ? Number(params.get('cap')) : null
const fixtureBots = (
  areas
    ? [
        ['b1', 'Berga', 'berga'],
        ['b2', 'Lia', 'suporte'],
        ['b3', 'Nico', 'developer'],
        ['b4', 'Bia', 'financeiro'],
        ['b5', 'Tom', 'designer'],
      ]
    : [
        ['b1', 'Bot de Suporte', '05-rembrandt'],
        ['b2', 'Bot de Notas', '05-rembrandt'],
        ['b3', 'Bot de Relatórios', '05-rembrandt'],
      ]
).map(([sessionId, title, avatar]) => ({ sessionId, title, avatar, isOwner: true }))

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)
if (eleven) localStorage.setItem('mexerica.voice.readAloud.u1', 'elevenlabs')

const voice = {
  version: 1,
  call: [],
  keys: dictation
    ? ['openai', 'google', 'xai', 'elevenlabs', 'meta']
    : eleven || audio
      ? ['openai', ...readers]
      : ['openai', 'google', 'xai'],
  realtime: [],
  stt: ['openai', 'google', 'xai'],
  speechVoices: eleven ? readers : [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
  ...(params.get('v1') ? {} : { settingsV2: true }),
  tts: eleven ? readers : ['openai'],
  botVoice: 1,
  ...(areas && { botVoiceAreas: areaOffer }),
  ...(params.get('cost') === 'off' ? {} : { cost: 1 }),
  ...(dictation
    ? { dictation: { providers: ['deepgram', 'elevenlabs', 'meta'], museTerms: 1 } }
    : {}),
  ...(audio
    ? {
        audioTools: {
          services: ['elevenlabs'],
          tools: ['speech', 'sound_effects', 'clean_audio'],
          dailyLimit: 20,
        },
      }
    : {}),
  ...(params.get('relay')
    ? {
        relay: {
          protocol: 1,
          providers: areas ? ['openai', 'google'] : ['openai'],
          audio: ['pcm16'],
          maxCallSeconds: 1800,
          silenceChoices: [30, 60, 120],
        },
      }
    : {}),
}
const dictationState = {
  enabled: params.get('dictate') !== 'off',
  shortcut: 'CommandOrControl+Alt+Shift+D',
}
const noop = () => null
const transcription = {
  provider: params.get('deepgram') ? 'deepgram' : 'mamute',
  sources: { whatsapp: !areas, files: true, meetings: !areas && params.get('meetings') !== 'off' },
}
const known: Record<string, (...args: unknown[]) => unknown> = {
  ...botAreaHandlers(
    fixtureBots.map((bot) => bot.sessionId),
    params.get('areas') === 'partial',
  ),
  apiUrlSync: () => 'https://voz.exemplo.test',
  onMexericaStopReading: () => noop,
  mexericaVoiceCapabilities: () => voice,
  mexericaVoiceKeys: () => [
    { provider: 'openai', last4: 'f1x7', status: 'ok', checkedAt: '2026-12-01T00:00:00Z' },
    ...(areas
      ? [{ provider: 'google', last4: 'f2x7', status: 'ok', checkedAt: '2026-12-01T00:00:00Z' }]
      : []),
    ...(elevenKey
      ? [{ provider: 'elevenlabs', last4: 'k9q2', status: 'ok', checkedAt: '2026-12-01T00:00:00Z' }]
      : []),
  ],
  mexericaMuseTerms: () => ({ version: 1, accepted: params.get('muse') === 'accepted' }),
  mexericaAcceptMuseTerms: () => ({ version: 1, accepted: true }),
  mexericaSpeechVoices: () => ({
    google: {
      models: ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'],
      voices: ['Kore', 'Puck', 'Charon'],
      chosen: { model: 'gemini-3.8-flash-tts', voice: 'Kore' },
    },
    xai: { models: [], voices: ['eve', 'ara'], chosen: { model: null, voice: 'eve' } },
    elevenlabs: {
      models: ['eleven_v4_turbo', 'eleven_v4'],
      voices: ['FixtureVoice0001', 'FixtureVoice0002', 'FixtureVoice0003'],
      labels: areas
        ? { FixtureVoice0001: 'Clara', FixtureVoice0002: 'Rafael', FixtureVoice0003: 'Caio' }
        : { FixtureVoice0001: 'Narradora calma', FixtureVoice0002: 'Voz do suporte' },
      chosen: { model: 'eleven_v4_turbo', voice: 'FixtureVoice0001' },
    },
  }),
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
  mexericaAudioTools: (_team: unknown, target: unknown) =>
    (target as { botId?: string }).botId
      ? { services: { elevenlabs: { enabled: audioChoice.enabled, allowed: audio !== 'some' } } }
      : { choice: audioChoice },
  mexericaVoiceCost: (target: unknown) =>
    (target as { botId?: string } | undefined)?.botId
      ? {
          ...costMonth,
          blocks: { ...costMonth.blocks, dictation: block(), readAloud: block(), live: block() },
          estimateUsd: 0.084,
        }
      : {
          ...costMonth,
          cap: {
            usd: capUsd,
            state: capUsd === null ? 'none' : capUsd <= costMonth.estimateUsd ? 'reached' : 'near',
          },
          prices: costPrices,
        },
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
  globalDictationGetState: () => dictationState,
  globalDictationConfigure: (patch: unknown) => {
    Object.assign(dictationState, patch)

    return { ok: true, state: dictationState }
  },
  mexericaBotToolsOffer: () => ({ translation: true }),
  mexericaBotTools: () => ({ transcription: true, translation: false }),
  mexericaLiveCallOptions: (provider: unknown) => ({
    provider,
    models:
      provider === 'google' ? ['gemini-live-1', 'gemini-4-live'] : ['gpt-live-1.2', 'gpt-live-1.1'],
    defaultModel: provider === 'google' ? 'gemini-live-1' : 'gpt-live-1.2',
    voices:
      provider === 'google'
        ? ['Kore', 'Puck', 'Zephyr']
        : ['marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'],
    defaultVoice: provider === 'google' ? 'Kore' : 'marin',
  }),
}
const api = new Proxy(known, {
  get: (target, key: string) =>
    key === 'apiUrlSync' || key === 'onMexericaStopReading'
      ? target[key]
      : (...args: unknown[]) => Promise.resolve(target[key]?.(...args) ?? null),
})

Object.assign(window, { api })
await import('../../src/index.css')
if (params.get('style') === 'classic') {
  await import('../../src/mexerica/theme/classic.css')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
}
const { queryClient } = await import('../../src/lib/query/client')
const { queryKeys } = await import('../../src/lib/query/keys')

queryClient.setQueryDefaults(queryKeys.agentSessions('t1'), { staleTime: Infinity })
queryClient.setQueryData(queryKeys.agentSessions('t1'), fixtureBots)
const { BotAudioToolsSection } = await import('../../src/mexerica/voice/BotAudioToolsSection')
const { VoiceSettingsSection } = await import('../../src/mexerica/voice/VoiceSettingsSection')
const { BotVoiceSection } = await import('../../src/mexerica/voice/BotVoiceSection')
const { BotVoiceBadge } = await import('../../src/mexerica/voice/BotVoiceBadge')
const { BotVoiceCostSection } = await import('../../src/mexerica/voice/BotVoiceCostSection')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { SummaryMenuNote, SummaryRow, SummarySection } =
  await import('../../src/components/agent/summary/ChatSummaryRows')
const { BotToolsSection } = await import('../../src/mexerica/bot-tools/BotToolsSection')
const { t } = await import('../../src/i18n')
const { Cpu, FolderOpen } = await import('lucide-react')
const panel = params.get('panel')

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      {panel ? (
        <CurrentUserContext.Provider value={{ id: 'u1' } as never}>
          <div className="flex min-h-screen justify-end bg-main text-main">
            <aside
              className={`flex flex-col gap-3 border-l border-main px-3.5 py-3 ${panel === 'wide' ? 'w-[440px]' : 'w-[304px]'}`}
            >
              <SummarySection title={t('Where it runs')}>
                <SummaryRow
                  icon={<Cpu className="size-3.5" strokeWidth={1.8} />}
                  label={t('AI used')}
                  note={<SummaryMenuNote>Gemini Neon · Alto</SummaryMenuNote>}
                />
              </SummarySection>
              <SummarySection title={t('Files')}>
                <SummaryRow
                  icon={<FolderOpen className="size-3.5" strokeWidth={1.8} />}
                  label={t('Files')}
                  note="0 B"
                />
              </SummarySection>
              <BotVoiceSection teamId="t1" bot="b1" owned />
              <BotAudioToolsSection teamId="t1" bot="b2" owned />
              <BotToolsSection teamId="t1" bot="b3" owned />
            </aside>
          </div>
        </CurrentUserContext.Provider>
      ) : (
        <div className="flex min-h-screen bg-appBg text-main">
          <main className="m-2 min-w-0 flex-1 rounded-2xl border border-main bg-main">
            <div
              className={
                areas
                  ? 'mx-auto max-w-[1080px] px-4 py-6 md:px-8'
                  : 'mx-auto max-w-[640px] px-8 py-10'
              }
            >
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
                  <BotAudioToolsSection teamId="t1" bot="b2" owned />
                  <BotVoiceCostSection bot="b2" owned />
                </CurrentUserContext.Provider>
              ) : (
                <VoiceSettingsSection userId="u1" teamId="t1" />
              )}
            </div>
          </main>
        </div>
      )}
    </ToastProvider>
  </QueryClientProvider>,
)
