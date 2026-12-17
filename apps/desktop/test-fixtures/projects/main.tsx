// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { createRoot } from 'react-dom/client'

import { areas, capyOverview, CAPY, conversations, liveStates, MEXERICA, projects } from './data'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('mexerica.projects.view', params.get('view') ?? 'list')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const api = {
  mexericaProjects: (_team: string, op: { kind: string; projectId?: string }) => {
    if (op.kind === 'capabilities')
      return Promise.resolve({ ok: true, value: { projects: 1, projectsArea: 1 } })
    if (op.kind === 'list') return Promise.resolve({ ok: true, value: { projects } })
    if (op.kind === 'area')
      return Promise.resolve({
        ok: true,
        value: areas[op.projectId ?? ''] ?? { groups: [], placements: [] },
      })

    return Promise.resolve({ ok: true, value: null })
  },
  mexericaPlugins: (_team: string, op: { kind: string }) => {
    if (op.kind === 'projectOverview') return Promise.resolve(capyOverview)
    if (op.kind === 'captains')
      return Promise.resolve({
        captains: [
          {
            id: 'captain_demo',
            name: 'Mexerica Powers',
            face: '🍊',
            status: 'working',
            needsYou: true,
            ask: 'Posso abrir o PR da tela inicial?',
          },
        ],
      })
    if (op.kind === 'captainMessages')
      return Promise.resolve({
        messages: [
          {
            id: 'm1',
            from: 'person',
            author: 'Guilherme',
            text: 'Como está a tela inicial?',
            at: null,
          },
          {
            id: 'm2',
            from: 'captain',
            text: 'Os testes passaram. Falta só a sua confirmação para abrir o PR.',
            at: null,
          },
        ],
        older: null,
        newer: null,
      })
    if (op.kind === 'projectThread')
      return Promise.resolve({
        destination: CAPY,
        thread: {
          ...capyOverview.overview.threads[0],
          lastReply: {
            text: 'Rodei os testes no celular. Dois botões ficaram pequenos; sugiro aumentar.',
            at: '',
          },
          activity: ['Rodou os testes', 'Abriu o simulador'],
          pullRequests: [],
        },
      })

    return Promise.resolve({
      destinations: [
        {
          id: CAPY,
          name: 'Mexerica',
          target: { provider: 'capy', project: 'project_demo' },
          detail: 'Projeto acessível',
          grants: {},
          actions: [],
          mexericaProjectId: MEXERICA,
        },
      ],
      plans: [],
      providers: ['capy'],
      features: ['overview', 'projectLink', 'captainChat'],
      overviewProviders: ['capy'],
    })
  },
  agentListConversations: () => Promise.resolve({ conversations, nextCursor: null }),
}

Object.assign(window, { api })
const { queryClient } = await import('../../src/lib/query/client')
const { queryKeys } = await import('../../src/lib/query/keys')
const { publishRuntimeStates } = await import('../../src/lib/agentRuntimeStates')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ProjectsPage } = await import('../../src/mexerica/projects-area/ProjectsPage')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
if (new URLSearchParams(location.search).get('style') === 'classic')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
queryClient.setQueryData(queryKeys.agentSessions('demo'), conversations)
publishRuntimeStates(liveStates)

export function Demo() {
  const [filter, setFilter] = React.useState(params.get('filter') ?? '')

  return (
    <div className="flex min-h-screen bg-appBg text-main">
      <main className="m-2 flex-1 rounded-2xl border border-main bg-main">
        <ProjectsPage
          teamId="demo"
          filter={filter}
          onFilterChange={setFilter}
          onOpenConversation={() => {}}
          onOpenAgentChat={() => {}}
        />
      </main>
    </div>
  )
}

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider
      value={{ id: 'demo', name: 'Guilherme', username: 'demo', email: 'demo@example.invalid' }}
    >
      <Demo />
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)
