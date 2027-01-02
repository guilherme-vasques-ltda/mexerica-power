// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A project open on its own Bot (MEP-1974), with made-up projects: /bot.html, ?dark, ?classico,
// ?lang=<locale>, ?filter=<address inside the project>, ?semIa for a team with no AI, ?vazio with no work.
// ?pasta=equipe|sem|sumiu for its Drive folder: the team's, none, or its own one removed in Drive.
// ?issues=<screen of issues.html> for a server that keeps Linear issues.
import { QueryClientProvider } from '@tanstack/react-query'
import { PanelRight } from 'lucide-react'
import React from 'react'
import { createRoot } from 'react-dom/client'

import { driveFolderAnswer, libraryAnswers } from './bot-library'
import { BOTS } from './issues-data'
import { answer } from './issues-server'
import { GIFTS, chats, deliverable, places, tasksOf } from './onde-dados'
import { shopBots } from './shop-tasks'

const params = new URLSearchParams(location.search)
const tela = params.get('tela') ?? 'escolher'
const theme = params.has('dark') ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('atlas.theme', theme)
document.documentElement.classList.add(theme)

const pasta = params.get('pasta')
const driveFolder =
  pasta === 'sem'
    ? {}
    : { [pasta === 'equipe' ? 'driveFolder' : 'personalDriveFolder']: 'Projetos/Loja Aurora' }
const AURORA = '11111111-1111-4111-8111-111111111111'
const PESQUISA = '22222222-2222-4222-8222-222222222222'
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const project = (id: string, fields: object) => ({
  id,
  folder: `Mexerica/${id}`,
  repos: [],
  instructions: '',
  rules: [],
  visibility: 'private',
  memberIds: [],
  createdBy: 'demo',
  canEdit: true,
  revision: 1,
  updatedAt: minutesAgo(3),
  ...fields,
})
let projects = [
  project(AURORA, {
    name: 'Loja Aurora',
    ...driveFolder,
    repos: [
      { fullName: 'exemplo-ltda/loja-web', branch: 'main', useWithBots: true },
      { fullName: 'exemplo-ltda/loja-api', branch: 'main', useWithBots: true },
      { fullName: 'exemplo-ltda/loja-legado', branch: 'release', useWithBots: false },
    ],
    instructions: 'A loja vende plantas e vasos. O público compra pelo celular.',
    rules: [
      {
        id: 'aaaaaaaa-0000-4000-8000-000000000001',
        text: 'Rode os testes antes de propor uma alteração.',
        active: true,
      },
      {
        id: 'aaaaaaaa-0000-4000-8000-000000000002',
        text: 'Mostre uma imagem de toda mudança de tela.',
        active: true,
      },
      {
        id: 'aaaaaaaa-0000-4000-8000-000000000003',
        text: 'Não mude preços sem perguntar antes.',
        active: false,
      },
    ],
  }),
  project(PESQUISA, { name: 'Pesquisa de mercado' }),
]
const bots: Record<string, { sessionId: string; name: string; avatar: string }> = {
  [AURORA]: { sessionId: 'bot-aurora', name: 'Loja Aurora', avatar: '07-ada' },
  [PESQUISA]: { sessionId: 'bot-pesquisa', name: 'Pesquisa de mercado', avatar: '16-athena' },
}
const issueScreen = params.get('issues')
const tasks = tasksOf(AURORA, tela === 'entregue')

if (tela === 'escolher') Object.assign(window, { __onde: places })
const conversation = (sessionId: string) => {
  const bot = Object.values(bots).find((item) => item.sessionId === sessionId)
  const task = tasks.find((item) => item.sessionId === sessionId)

  return {
    teamId: 'demo',
    firstMessage: '',
    messageCount: 2,
    isOwner: true,
    canManage: true,
    agentRuntime: 'pi',
    runtimeId: 'runtime-demo',
    createdAt: minutesAgo(60),
    lastActiveAt: minutesAgo(3),
    ...task,
    sessionId,
    title: bot?.name ?? task?.title ?? sessionId,
    ...(bot && { avatar: bot.avatar }),
    messages: chats(AURORA, tela === 'entregue')[sessionId] ?? [],
  }
}

type Op = { kind: string; projectId?: string; rules?: never[] }

const known: Record<string, (...args: never[]) => unknown> = {
  mexericaProjects: (_team: string, op: Op) => {
    if (issueScreen && op.kind.startsWith('projectIssue')) return answer(issueScreen, op as never)
    if (op.kind === 'openBot' && params.has('semIa'))
      return { ok: false, status: 409, message: '', code: 'project_bot_runtime_required' }
    if (op.kind === 'saveRules')
      projects = projects.map((item) =>
        item.id === op.projectId ? { ...item, rules: op.rules ?? [] } : item,
      )
    if (op.kind === 'cloudWorkStatus') return { ok: false, status: 404, message: '' }
    if (op.kind === 'deliverable') return { ok: true, value: { item: deliverable(AURORA) } }
    const answers: Record<string, unknown> = {
      capabilities: {
        projects: 1,
        projectsArea: 1,
        projectBot: 1,
        ...(issueScreen && { projectIssues: 1, projectIssueSplit: 1 }),
        projectRules: 1,
        projectFolders: 1,
        projectDriveFolder: 1,
        projectOwnFolder: 1,
        projectNotes: 1,
        projectCategories: 1,
        reposForBots: 1,
        deliverables: 1,
      },
      list: { projects },
      area: { groups: [], placements: [] },
      openBot: bots[op.projectId ?? ''],
      ...libraryAnswers(projects.find((item) => item.id === op.projectId)),
      saveRules: projects.find((item) => item.id === op.projectId),
    }

    return { ok: true, value: answers[op.kind] ?? null }
  },
  mexericaDrive: (_team: string, op: { kind: string; folder?: string }) =>
    driveFolderAnswer(op, pasta === 'sumiu'),
  mexericaPlugins: () => ({ destinations: [], plans: [], providers: [], features: [] }),
  agentListConversations: () => ({
    conversations: [
      ...tasks,
      ...shopBots,
      linked,
      ...(issueScreen ? BOTS.map((bot) => ({ ...bot, kind: 'bot' })) : []),
    ],
    nextCursor: null,
  }),
  agentGetConversation: (sessionId: string) => conversation(sessionId),
  agentListQueue: () => ({ messages: [], held: false }),
  agentGetSessionConfig: () => ({ status: 'ready', options: [{ id: 'model', kind: 'model', name: 'Model', currentValue: 'auto', options: [{ value: 'auto', name: 'Mexerica AI' }] }] }),
  agentGetAutoModeBypass: () => ({ enabled: false, bypass: false }),
  fileTransferListDownloads: () => ({ groups: [] }),
  boxListDevices: () => ({ devices: [] }),
  localRuntimeLatestAgentVersions: () => ({}),
  atlasGetRuntimeModelConfig: () => ({ status: 'ready', options: [{ id: 'model', kind: 'model', name: 'Model', currentValue: 'auto', options: [{ value: 'auto', name: 'Mexerica AI' }] }] }),
  atlasGetRuntimeInstanceStatus: () => ({
    configured: true,
    selected: true,
    online: true,
    connected: true,
    attachedConversations: 0,
    busyConversations: 0,
  }),
  atlasListRuntimeInstances: () => [
    {
      id: 'runtime-demo',
      provider: 'pi',
      label: 'Mexerica AI',
      status: 'active',
      kind: 'managed',
      createdAt: minutesAgo(9000),
    },
  ],
}
const api = new Proxy(known, {
  get: (target, key: string) =>
    key.endsWith('Sync')
      ? () => 'https://exemplo.test'
      : key.startsWith('on')
        ? () => () => {}
        : (...args: never[]) =>
            Promise.resolve().then(
              () => target[key]?.(...args) ?? (key.includes('List') ? [] : null),
            ),
})

Object.assign(window, { api })
const { queryClient } = await import('../../src/lib/query/client')
const { queryKeys } = await import('../../src/lib/query/keys')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ThemeProvider } = await import('../../src/hooks/ThemeProvider')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { ProjectsPage } = await import('../../src/mexerica/projects-area/ProjectsPage')
const { AgentPanel } = await import('../../src/components/agent/AgentPanel')
const { startNextTaskIn } = await import('../../src/lib/taskProjects')

if (tela === 'escolher') startNextTaskIn('demo', null, 'Loja Aurora', AURORA)

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
if (params.has('classico')) document.documentElement.dataset.mexericaStyle = 'classic'
const linked = {
  ...conversation('bot-teo'),
  title: 'Téo',
  avatar: '05-rembrandt',
  mexericaProjectId: AURORA,
}

queryClient.setQueryData(queryKeys.agentSessions('demo'), [...tasks, ...shopBots, linked] as never)

export function Demo() {
  const [filter, setFilter] = React.useState(tela === 'escolher' ? AURORA : `${AURORA}/work/${GIFTS}`)

  return (
    <div className="flex bg-appBg text-main" style={{ height: '100vh' }}>
      <main data-workspace-focus-surface="session" className="flex min-w-0 flex-1">
        <div className="workspace-content-surface flex min-w-0 flex-1 flex-col overflow-hidden">
          {tela === 'escolher' ? (
            <AgentPanel variant="page" open userName="Ana" teamId="demo" autoFocusComposer />
          ) : (
          <ProjectsPage
            teamId="demo"
            filter={filter}
            onFilterChange={setFilter}
            onOpenConversation={() => {}}
            onOpenAgentChat={() => {}}
          />
          )}
        </div>
      </main>
      {/* The app draws it over this corner, so the header has to leave it room. */}
      <button
        type="button"
        aria-label="Painel"
        className="workspace-dock-toggle flex h-7 w-7 items-center justify-center rounded-md text-secondary"
      >
        <PanelRight className="h-4 w-4" strokeWidth={1.7} />
      </button>
    </div>
  )
}

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <ThemeProvider isolated>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <CurrentUserContext.Provider
          value={{ id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' }}
        >
          <Demo />
        </CurrentUserContext.Provider>
      </ToastProvider>
    </QueryClientProvider>
  </ThemeProvider>,
)
