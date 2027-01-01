// A team project, its Tasks and its issues, with fictional data: nothing is sent.
// ?at=issues or issues/<issue>, and the ?screen= of issues.tsx, plus unlinkedmember and viewer.
// &name=long &theme=light|dark &lang=pt-BR
import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { IssuesOperation } from '../../shared/mexerica/project-issues/request'

import { BOTS, PROJECT_ID, RUNNING, TEAM } from './issues-data'
import { answer } from './issues-server'

const params = new URLSearchParams(location.search)
const screen = params.get('screen') ?? 'list'
const SUMMER = '20000000-0000-4000-8000-000000000001'
const REOPENING = '20000000-0000-4000-8000-000000000002'
const GROUPS: [string | null, ('done' | 'working' | 'waiting')[]][] = [
  [SUMMER, ['done', 'done', 'done', 'working', 'working', 'waiting', 'waiting']],
  [REOPENING, ['done', 'done', 'working', 'waiting']],
  [null, ['done', 'working']],
]
const TITLES = [
  ['Fotos', 'Etiquetas', 'Vitrine', 'Cartazes', 'Preços', 'Modelos', 'Cores'],
  ['Convites', 'Música', 'Cardápio', 'Fachada'],
  ['Frete', 'Trocas'],
]
const now = new Date().toISOString()
const tasks = GROUPS.flatMap(([groupId, states], group) =>
  states.map((state, index) => ({
    groupId,
    conversation: {
      sessionId: `team-${group}-${index}`,
      userId: 'demo',
      title: TITLES[group]![index]!,
      firstMessage: '',
      agentRuntime: 'claude-code',
      lastActiveAt: now,
      mexericaProjectId: PROJECT_ID,
      isOwner: true,
      ...(state === 'working' && { activeRun: { streamId: `run-${index}`, startedAt: now } }),
      ...(state === 'waiting' && {
        inputRequests: [
          { id: 'ask', category: 'question', question: 'Qual?', status: 'open', askedAt: now },
        ],
      }),
    },
  })),
)
const project = {
  id: PROJECT_ID,
  name:
    params.get('name') === 'long' ? 'Loja Aurora Jardins, Vasos e Plantas de Casa' : 'Loja Aurora',
  folder: 'Mexerica/loja-aurora',
  repos: [],
  instructions: '',
  visibility: 'team',
  memberIds: [],
  createdBy: 'other',
  canEdit: true,
  revision: 1,
}
const ok = (value: unknown) => ({ ok: true, value })

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('mexerica.projects.view', params.get('view') ?? 'list')
document.documentElement.classList.add(params.get('theme') === 'dark' ? 'dark' : 'light')
if (screen === 'offline') Object.defineProperty(navigator, 'onLine', { get: () => false })

const api = {
  mexericaProjects: async (_team: string, op: IssuesOperation | { kind: string }) => {
    if (op.kind === 'capabilities')
      return ok({
        projects: 1,
        projectsArea: 1,
        projectWiki: 1,
        ...(screen !== 'noserver' && { projectIssues: 1, projectIssueSplit: 1 }),
      })
    if (op.kind === 'list') return ok({ projects: [project] })
    if (op.kind === 'area')
      return ok({
        groups: [
          { id: SUMMER, name: 'Coleção de verão', order: 1 },
          { id: REOPENING, name: 'Reabertura da loja', order: 2 },
        ],
        placements: tasks.flatMap(({ groupId, conversation }) =>
          groupId ? [{ ref: `task:${conversation.sessionId}`, groupId }] : [],
        ),
      })

    return (await answer(screen, op as IssuesOperation)) ?? ok(null)
  },
  agentListConversations: async () => ({
    conversations: [
      ...BOTS.map((bot) => ({ ...bot, kind: 'bot' })),
      ...tasks.map(({ conversation }) => conversation),
    ],
    nextCursor: null,
  }),
}

;(window as unknown as { api: unknown }).api = new Proxy(api as Record<string, unknown>, {
  get: (target, name) => target[String(name)] ?? (async () => null),
})

const { ProjectsPage } = await import('../../src/mexerica/projects-area/ProjectsPage')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { queryClient } = await import('../../src/lib/query/client')
const { publishRuntimeStates } = await import('../../src/lib/agentRuntimeStates')

await import('@fontsource-variable/nunito')
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

publishRuntimeStates(RUNNING.map((sessionId) => [sessionId, { state: 'active' }]))

export function Demo() {
  const [filter, setFilter] = useState([PROJECT_ID, params.get('at')].filter(Boolean).join('/'))

  return (
    <main
      data-at={filter}
      style={{ height: 'calc(100vh - 1rem)' }}
      className="m-2 overflow-auto rounded-2xl border border-main bg-main text-main scrollbar-thin"
    >
      <ProjectsPage
        teamId={TEAM}
        filter={filter}
        onFilterChange={setFilter}
        onOpenConversation={() => {}}
        onOpenAgentChat={() => {}}
      />
    </main>
  )
}

createRoot(document.getElementById('root') ?? document.body).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider
      value={{ id: 'demo', name: 'Marina', username: 'demo', email: 'demo@example.invalid' }}
    >
      <ToastProvider>
        <Demo />
      </ToastProvider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)
