// The Sub-tasks tree of the job summary, with fictitious data: ?theme=light|dark,
// ?locale=pt-BR|ur, ?state=ready|partial|loading|failed, ?width=300, ?deep and ?old (server without
// the model and computer of each step). ?list=short|long draws a whole list instead, as a project does.
import '@fontsource-variable/nunito'

import { createRoot } from 'react-dom/client'

import type { AgentConversation } from '../../src/api/agent-types'
import type { RuntimeExecution } from '../../src/lib/runtimeExecution'
import type { Listing } from '../../src/mexerica/work-tree/useTeamChats'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'
const listing = (params.get('state') ?? 'ready') as Listing

localStorage.clear()
localStorage.setItem('nuphos.locale', params.get('locale') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
localStorage.setItem('nuphos.theme', theme)
localStorage.setItem('nuphos.chatSummarySubAgentsFilter', 'all')
document.documentElement.classList.toggle('light', theme === 'light')
window.api = {
  agentCancelRuntime: () => Promise.resolve({ ok: true, status: 'cancelled' }),
} as unknown as typeof window.api

const [{ subTasksSection }, { Shop }] = await Promise.all([
  import('../../src/mexerica/work-tree/subTasksSection'),
  import('./Shop'),
  import('../../src/index.css'),
])

const chat = (
  sessionId: string,
  parentSessionId: string,
  title: string,
  extra: Partial<AgentConversation> = {},
) =>
  ({
    sessionId,
    parentSessionId,
    title,
    lastActiveAt: `2026-12-01T00:00:${sessionId.padStart(2, '0')}Z`,
    createdAt: '2026-12-01',
    agentRuntime: 'claude-code',
    ...extra,
  }) as AgentConversation

const checkpoint = (status: 'done' | 'blocked') => ({
  checkpoint: { status, summary: '', updatedAt: '2026-12-01' },
})

const chats = [
  chat('90', 'root', 'Montar o catálogo de primavera'),
  chat('80', '90', 'Fotografar os vasos'),
  chat('70', '80', 'Recortar o fundo das fotos'),
  chat('60', '90', 'Escrever as descrições', checkpoint('blocked')),
  chat('50', 'root', 'Conferir preços com o fornecedor de exemplo', {
    inputRequests: [
      { id: 'q', category: 'preference', question: '?', askedAt: '2026-12-01', status: 'open' },
    ],
  }),
  chat('40', 'root', 'Gerar o PDF para impressão'),
  chat('30', 'root', 'Revisar o texto da capa', checkpoint('done')),
  chat('20', 'root', 'Enviar a prévia para a loja'),
  chat('10', 'root', 'Separar as fotos da vitrine', {
    taskReport: { status: 'ready', at: '2026-12-01' },
  }),
]

const askedAt = '2026-12-01T09:00:00Z'
const turnAt = '2026-12-01T09:05:00Z'
const asked = {
  at: askedAt,
  agentChosen: false,
  runtimeLabel: 'Claude Code in Estúdio',
  model: { value: 'opus', source: 'inherited' as const, applied: true },
  effort: { value: 'high', source: 'inherited' as const, applied: false },
}
const lastTurn = {
  at: turnAt,
  ended: 'normal' as const,
  runtimeLabel: 'Claude Code in Estúdio',
  modelSource: 'configured' as const,
}
const executions: Record<string, AgentConversation['workExecution']> = {
  '90': {
    asked,
    lastTurn: {
      ...lastTurn,
      modelSource: 'responded',
      models: ['claude-opus-5-5'],
      comparison: 'same',
    },
  },
  '80': { asked, lastTurn: { ...lastTurn, models: null } },
  '60': { asked },
  '50': {
    asked,
    lastTurn: {
      ...lastTurn,
      models: ['claude-sonnet-5-5', 'claude-haiku-5'],
      comparison: 'different',
      repicked: true,
    },
  },
}

if (!params.has('old')) for (const row of chats) row.workExecution = executions[row.sessionId]

const states = new Map<string, RuntimeExecution>([
  ['70', { state: 'active' }],
  ['40', { state: 'idle', schemaVersion: 2, phase: 'failed' }],
  ['20', { state: 'disconnected' }],
])

// Ten levels, one status each, for checking a narrow panel.
const levels: Partial<AgentConversation>[] = [
  {},
  checkpoint('done'),
  checkpoint('blocked'),
  { taskReport: { status: 'ready', at: '2026-12-01' } },
  { taskReport: { status: 'waiting', at: '2026-12-01' } },
  { taskReport: { status: 'failed', at: '2026-12-01' } },
  {},
  {},
  {},
  {
    inputRequests: [
      { id: 'q', category: 'preference', question: '?', askedAt: '2026-12-01', status: 'open' },
    ],
  },
]
const deep = levels.map((extra, i) =>
  chat(String(i + 1), i === 0 ? 'root' : String(i), `Etapa ${String(i + 1)} do catálogo`, extra),
)

states.set('9', { state: 'active' })
const rows = params.has('deep') ? deep : chats

const section = subTasksSection({
  team: { chats: listing === 'loading' ? [] : rows, listing, retryListing: () => {} },
  teamId: 'sample',
  sessionId: 'root',
  userId: 'sample',
  runtimeStates: states,
  onOpen: () => {},
})

const list = params.get('list')

createRoot(document.getElementById('root')!).render(
  list ? (
    <Shop long={list === 'long'} width={Number(params.get('width') ?? 360)} />
  ) : (
    <main className="min-h-screen bg-surface-sheet p-3 text-main">
      <div
        style={{ width: Number(params.get('width') ?? 360) }}
        className="rounded-xl border border-line-control px-3.5 py-3"
      >
        {section?.content}
      </div>
    </main>
  ),
)
