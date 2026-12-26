// The suggested next message on the real composer, with fictitious data:
// ?theme=light|dark, ?style=classic, ?locale=pt-BR|ur and
// ?state=offer|menu|guest|off|settings|hero|replies|replies-menu, and
// ?ai=ready|missing|unsupported with ?on=0 for the replies switch in settings.
// ?legacy=1 shows settings from a server without decision support.
// ?phrases=1 starts with a few of the person's own phrases already learned.
import '@fontsource-variable/nunito'

import { createRoot } from 'react-dom/client'

import type { ReplyPreferences, ReplySwitch } from '../../shared/mexerica/reply-suggestions'

const params = new URLSearchParams(location.search)
const state = params.get('state') ?? 'offer'
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.clear()
localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
if (params.get('style') === 'classic') localStorage.setItem('mexerica.style', 'classic')
document.documentElement.classList.toggle('light', theme === 'light')
if (params.get('phrases') === '1') {
  const { learnPhrase } = await import('../../src/mexerica/phrase-complete/store')

  for (const text of [
    'Pode revisar o texto antes de enviar?',
    'Me mostra o que mudou desde ontem',
    'Me manda o resumo da semana em tópicos',
    'اس ہفتے کا خلاصہ بھیج دیں',
  ])
    for (let sent = 0; sent < 2; sent += 1) learnPhrase('pessoa-exemplo', text)
}

const idle = {
  schemaVersion: 2,
  state: 'idle',
  phase: 'idle',
  epoch: 'preview',
  providerEpoch: 'preview',
  actions: { send: true, cancel: false, steer: false },
} as const
const bot = state.startsWith('replies')
const settings: ReplySwitch = {
  version: 1,
  enabled: params.get('on') !== '0',
  ai: (params.get('ai') as ReplySwitch['ai']) ?? 'ready',
  preferences: {
    selection: null,
    prompt: '',
    personalize: true,
    ...(!params.has('legacy') && { decision: { mode: 'off' } }),
  },
  models: [
    { runtimeId: 'office', model: 'light', label: 'Casa · Mistral 5 Flash' },
    { runtimeId: 'personal', model: 'large', label: 'Escritório · DeepSeek Flash' },
  ],
  decisionModels: [{ runtimeId: 'office', model: 'check', label: 'Casa · Gemini Decision 2' }],
}
const known: Record<string, unknown> = {
  attachmentDirectoryPaths: [],
  mexericaReplySwitch: settings,
}

Object.assign(window, {
  api: new Proxy(
    {
      agentSetNextPromptGeneration: (_s: string, _t: string, generationEnabled: boolean) =>
        new Promise((resolve) => setTimeout(() => resolve({ version: 1, generationEnabled }), 400)),
      mexericaSetReplySwitch: (enabled: boolean) => Promise.resolve({ version: 1, enabled }),
      mexericaSetReplyPreferences: (_team: string, preferences: ReplyPreferences) =>
        Promise.resolve({ ...settings, preferences }),
    } as Record<string, unknown>,
    {
      get: (target, key) =>
        typeof key !== 'string' || key === 'then'
          ? undefined
          : key in target
            ? target[key]
            : () => Promise.resolve(key in known ? known[key] : null),
    },
  ),
})

const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { Composer } = await import('../../src/components/agent/panel/Composer')
const { NextPromptPreference } = await import('../../src/mexerica/next-prompt/NextPromptPreference')
const { ReplySuggestionsPreference } =
  await import('../../src/mexerica/next-prompt/ReplySuggestionsPreference')
const { PhrasePreference } = await import('../../src/mexerica/phrase-complete/PhrasePreference')
const { t } = await import('../../src/i18n')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const capability = {
  version: 1 as const,
  generationEnabled: state !== 'off',
  canManageGeneration: state !== 'guest',
  shared: true,
  suggestionId: state === 'off' ? null : 'exemplo-1',
}
const replies = {
  teamId: 'equipe',
  id: 'exemplo-1',
  options: [
    'Me mostre a versão curta primeiro',
    'Podemos começar na segunda, dia 11',
    'O que muda no preço entre as duas?',
  ],
}
const suggestion =
  state === 'off' ? null : 'Agora rode os testes de integração e me diga o que falhou.'

export function BotChat() {
  return (
    <div className="flex flex-col gap-4 pb-6 text-[14.5px] leading-relaxed text-main">
      <div className="user-message-bubble ml-auto max-w-[80%] rounded-2xl px-4 py-2.5">
        Como está a proposta do cliente novo?
      </div>
      <p className="max-w-[90%]">
        Deixei duas versões prontas: uma mais curta, para mandar por e-mail, e outra completa, com
        os prazos de cada etapa. Falta só definir a data de início.
      </p>
    </div>
  )
}

export function Conversation() {
  return (
    <div className="flex flex-col gap-4 pb-6 text-[14.5px] leading-relaxed text-main">
      <div className="user-message-bubble ml-auto max-w-[80%] rounded-2xl px-4 py-2.5">
        Corrija o filtro de data na página de pedidos.
      </div>
      <p className="max-w-[90%]">
        Pronto. O filtro agora usa o fuso horário do cliente e a página mantém o período escolhido.
      </p>
    </div>
  )
}

export function Preview() {
  if (state === 'settings')
    return (
      <div className="mx-auto max-w-[640px] rounded-xl bg-surface-sheet p-8">
        <NextPromptPreference />
        <ReplySuggestionsPreference teamId="equipe" />
        <PhrasePreference />
      </div>
    )

  return (
    <div className="mx-auto flex max-w-[720px] flex-col">
      {bot ? <BotChat /> : state !== 'hero' && <Conversation />}
      <Composer
        variant={state === 'hero' ? 'hero' : undefined}
        onSend={() => true}
        onStop={() => undefined}
        modelSession={{ sessionId: 'exemplo', teamId: 'equipe' }}
        runtimeState={idle}
        draftKey="exemplo"
        promptSuggestion={state === 'hero' ? null : suggestion}
        promptSuggestionId="exemplo-1"
        nextPrompt={bot ? undefined : capability}
        placeholder={bot ? t('Message {name}', { name: 'Clara' }) : undefined}
        replies={bot ? replies : undefined}
      />
    </div>
  )
}

const root = document.getElementById('root')
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

if (root)
  createRoot(root).render(
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <CurrentUserContext.Provider value={{ id: 'pessoa-exemplo' } as never}>
          <main className="min-h-screen bg-appBg p-8 text-primary">
            <Preview />
          </main>
        </CurrentUserContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>,
  )

if (state === 'menu' || state === 'guest' || state === 'replies-menu')
  setTimeout(() => {
    const trigger = document.querySelector<HTMLElement>(`[aria-label="${t('Suggestion options')}"]`)

    trigger?.click()
  }, 800)
