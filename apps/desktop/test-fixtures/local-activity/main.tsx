// Settings > Local exec with fictitious data: ?theme=light|dark and ?locale=<code>.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', params.get('theme') ?? 'dark')

const TEAM = 'team-exemplo'
const ME = 'user-ana'
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
const entry = (
  id: string,
  minutes: number,
  command: string,
  outcome: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  deviceId: 'device-exemplo',
  actorUserId: ME,
  conversationOwnerUserId: ME,
  origin: 'user',
  teamId: TEAM,
  sessionId: 'session-mike',
  conversationTitle: 'Mike',
  command,
  commandRedacted: false,
  requestedAt: minutesAgo(minutes),
  dispatchedAt: null,
  finishedAt: null,
  durationMs: 1200,
  outcome,
  exitCode: null,
  reason: null,
  ...extra,
})
const entries = [
  entry('1', 2, '[browser] open https://capy.ai/', 'ok', { durationMs: 2100 }),
  entry('2', 3, '[computer-use] get_guide {}', 'ok', { durationMs: 3300 }),
  entry(
    '3',
    5,
    "[browser] eval tab=2 (async()=>{const r=await fetch('/api/pedidos');return r.status})()",
    'ok',
    { durationMs: 840 },
  ),
  entry('4', 9, 'vault_list', 'ok', { durationMs: 410 }),
  entry('5', 12, '[browser] phone dock', 'unknown', { durationMs: null }),
  entry('6', 15, '[computer-use] tool=list_apps category=observation target=redacted', 'rejected', {
    durationMs: null,
  }),
  entry('7', 40, 'git status --short', 'ok', {
    exitCode: 0,
    origin: 'trigger',
    sessionId: 'session-relatorio',
    conversationTitle: 'Relatório semanal',
  }),
  entry('8', 95, 'npm test', 'ok', {
    exitCode: 1,
    durationMs: 42_000,
    origin: 'automation',
    sessionId: 'session-relatorio',
    conversationTitle: 'Relatório semanal',
  }),
  entry('9', 130, 'local_download "/Users/ana/Downloads/planilha.csv"', 'timeout', {
    durationMs: 40_000,
    actorUserId: 'user-bruno',
  }),
]
const conversations = [
  { sessionId: 'session-mike', title: 'Mike', avatar: 'mike', kind: 'agent' },
  {
    sessionId: 'session-relatorio',
    title: 'Relatório semanal',
    kind: 'agent',
    parentSessionId: 'session-mike',
  },
]

Object.assign(window, {
  api: {
    deviceGetIdentity: () =>
      Promise.resolve({ deviceId: 'device-exemplo', label: 'MacBook-Pro-de-Ana.local' }),
    deviceListAudit: () => Promise.resolve({ entries, nextCursor: null }),
    deviceSetLabel: (label: string) => Promise.resolve({ deviceId: 'device-exemplo', label }),
    agentListConversations: () => Promise.resolve({ conversations, nextCursor: null }),
    appSetNativeTheme: () => Promise.resolve(),
  },
})

const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { queryClient } = await import('../../src/lib/query/client')
const { LocalExecSection } = await import('../../src/views/settings/LocalExecSection')

await import('../../src/index.css')

const root = document.getElementById('root')

if (root)
  createRoot(root).render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext.Provider
          value={{ id: ME, name: 'Ana', email: 'ana@example.com', username: 'ana' }}
        >
          <main className="min-h-screen bg-surface-sheet p-8 text-primary">
            <div className="mx-auto max-w-2xl">
              <LocalExecSection currentTeamId={TEAM} onOpenConversation={() => {}} />
            </div>
          </main>
        </CurrentUserContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>,
  )
