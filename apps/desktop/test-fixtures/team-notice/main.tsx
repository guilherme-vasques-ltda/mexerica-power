// ?locale=pt-BR, ?theme=light|dark, ?style=classic, ?role=VIEWER and ?text=long
import { createRoot } from 'react-dom/client'

import type { TeamNoticeDraft } from '../../shared/mexerica/team-notice'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'light')
const classic = params.get('style') === 'classic'

if (classic) localStorage.setItem('mexerica.style', 'classic')
const LONG =
  'Sexta-feira a padaria fecha às 14h para a troca do forno. Os pedidos de sábado precisam entrar até quinta às 18h. Dúvidas com a Marina, no canal de entregas. Obrigado a todos pela ajuda na semana! 🧡'
let state = {
  maxChars: 200,
  notice: {
    text: params.get('text') === 'long' ? LONG : 'Sexta-feira a padaria fecha às 14h.',
    until: new Date(Date.now() + 6 * 86_400_000).toISOString(),
    revision: 'one',
  } as { text: string; until: string; revision: string } | null,
}
const known: Record<string, unknown> = {
  localDiagnosticsGetState: async () => ({
    revision: 1,
    pressure: { thermal: 'nominal', thermalNotice: null, cpu: [] },
    paused: [],
    conflict: null,
  }),
  mexericaTeamNotice: async () => state,
  mexericaPublishTeamNotice: async (_team: string, { text, until }: TeamNoticeDraft) => {
    state = { ...state, notice: { text, until, revision: crypto.randomUUID() } }

    return state
  },
  mexericaRemoveTeamNotice: async () => {
    state = { ...state, notice: null }

    return state
  },
}

Object.assign(window, {
  api: new Proxy(known, {
    get: (all, key: string) =>
      all[key] ?? (key.startsWith('on') ? () => () => undefined : async () => []),
  }),
})
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../src/lib/query/client')
const { TopBar } = await import('../../src/mexerica/shell/TopBar')
const { TeamNoticeCard } = await import('../../src/mexerica/team-notice/TeamNoticeCard')
const team = { id: 'team', name: 'Padaria Sol', role: params.get('role') ?? 'ADMINISTRATOR' }

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
if (classic) document.documentElement.setAttribute('data-mexerica-style', 'classic')
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <ToastProvider>
        <main className="min-h-screen bg-main">
          <TopBar teamId="team" teamSegment={{ label: team.name }} onToggleCollapse={() => {}} />
          <div className="mx-auto max-w-2xl px-6">
            <TeamNoticeCard team={team as never} />
          </div>
        </main>
      </ToastProvider>
    </ThemeProvider>
  </QueryClientProvider>,
)
