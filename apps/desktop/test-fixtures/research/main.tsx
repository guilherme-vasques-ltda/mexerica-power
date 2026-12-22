// Web research with made-up data, for screenshots: vite --config vite.research-preview.config.mjs
// ?theme=dark, ?lang=en, ?style=classic, ?screen=settings|bot|chat, ?state=empty|invalid (both keys saved by default).
import '@fontsource-variable/nunito'

import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type { ResearchOp } from '../../src/mexerica/research/window-api'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const screen = params.get('screen') ?? 'settings'
const shown = params.get('state')

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const key = (provider: string, last4: string, status = 'ok') => ({
  provider,
  last4,
  status,
  checkedAt: '2026-12-21T00:00:00Z',
})
let state = {
  active: shown === 'empty' ? null : 'exa',
  keys:
    shown === 'empty'
      ? []
      : [key('exa', 'k9q2', shown === 'invalid' ? 'invalid' : 'ok'), key('firecrawl', 'f1x7')],
  bots: { exa: ['b1', 'b3'], firecrawl: ['b2'] } as Record<string, string[]>,
}

function research(op: ResearchOp) {
  if (op.kind === 'offer')
    return { research: { services: ['exa', 'firecrawl'], callsPerTurn: 10, callsPerDay: 50 } }
  if (op.kind === 'active') state = { ...state, active: op.service }
  if (op.kind === 'removeKey')
    state = {
      ...state,
      active: state.active === op.service ? null : state.active,
      keys: state.keys.filter(({ provider }) => provider !== op.service),
    }
  if (op.kind === 'saveKey')
    state = {
      ...state,
      keys: [
        ...state.keys.filter(({ provider }) => provider !== op.service),
        key(op.service, op.key.slice(-4)),
      ],
    }
  if (op.kind === 'bot')
    for (const [service, on] of Object.entries(op.services)) {
      const others = (state.bots[service] ?? []).filter((id) => id !== op.botId)

      state = { ...state, bots: { ...state.bots, [service]: on ? [...others, op.botId] : others } }
    }

  return state
}

const known: Record<string, (...args: never[]) => unknown> = {
  apiUrlSync: () => 'https://pesquisa.exemplo.test',
  mexericaResearch: async (op: ResearchOp) => research(op),
}

Object.assign(window, {
  api: new Proxy(known, {
    get: (target, name: string) => target[name] ?? (() => Promise.resolve(null)),
  }),
})
await import('../../src/index.css')
if (params.get('style') === 'classic') {
  await import('../../src/mexerica/theme/classic.css')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
}
const { queryClient } = await import('../../src/lib/query/client')
const { queryKeys } = await import('../../src/lib/query/keys')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { ResearchSettingsSection } =
  await import('../../src/mexerica/research/ResearchSettingsSection')
const { BotResearchSection } = await import('../../src/mexerica/research/BotResearchSection')
const { ResearchSourcesCard } = await import('../../src/mexerica/research/ResearchSourcesCard')

queryClient.setQueryDefaults(queryKeys.agentSessions('t1'), { staleTime: Infinity })
queryClient.setQueryData(
  queryKeys.agentSessions('t1'),
  ['Bot de Suporte', 'Bot de Notas', 'Bot de Relatórios'].map((title, index) => ({
    sessionId: `b${index + 1}`,
    title,
    avatar: '05-rembrandt',
    isOwner: true,
  })),
)

const found = {
  service: 'Exa',
  sources: [
    {
      title: 'Guia de compostagem em apartamento',
      url: 'https://exemplo.com/compostagem',
      domain: 'exemplo.com',
      date: '2026-12-01',
    },
    {
      title: 'Como montar uma horta na varanda',
      url: 'https://exemplo.org/horta',
      domain: 'exemplo.org',
      date: '2026-11-18',
    },
    { title: 'Perguntas frequentes', url: 'https://exemplo.net/faq', domain: 'exemplo.net' },
  ],
}
const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <CurrentUserContext.Provider value={{ id: 'u1' } as never}>
        <div className="flex min-h-screen bg-appBg text-main">
          <main className="m-2 min-w-0 flex-1 rounded-2xl border border-main bg-main">
            <div className="mx-auto max-w-[640px] px-8 py-10">
              {screen === 'bot' ? (
                <BotResearchSection bot="b1" owned />
              ) : screen === 'chat' ? (
                <ResearchSourcesCard found={found} />
              ) : (
                <ResearchSettingsSection userId="u1" teamId="t1" />
              )}
            </div>
          </main>
        </div>
      </CurrentUserContext.Provider>
    </ToastProvider>
  </QueryClientProvider>,
)
