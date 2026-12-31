// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fictional deliverables for the Entregáveis preview: no account, no service, nothing is sent.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type {
  Deliverable,
  DeliverablesOperation,
} from '../../src/mexerica/projects-area/deliverables/contract'
import type { ProjectOperation } from '../../src/mexerica/projects/contract'

import {
  FILE_ID,
  GROUP_ID,
  PLAN_ID,
  PROJECT_ID,
  REVIEW_ID,
  SPEC_ID,
  TEAM,
  WALKTHROUGH_ID,
  area,
  author,
  conversations,
  items,
} from './entregaveis-data'
import { commentAnswer } from './entregaveis-comments'
import { CARD_PART, driveAnswer, shortcutAnswer } from './entregaveis-drive'
import { historyAnswer } from './entregaveis-history'

const now = '2026-12-19T18:30:00.000Z'
const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'
const screen = params.get('screen') ?? 'list'
const subpage = params.get('page')

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('mexerica.projects.view', params.get('view') ?? 'list')
document.documentElement.classList.add(theme)

const project = {
  id: PROJECT_ID,
  name: 'Loja da Ana',
  folder: 'Mexerica/loja-da-ana',
  repos: [],
  instructions: '',
  visibility: 'team',
  memberIds: [],
  createdBy: 'demo',
  canEdit: true,
  revision: 1,
}

const failure = (status: number, code: string, message: string) => ({
  ok: false,
  status,
  message: `__ATLAS_API_ERROR__${JSON.stringify({ message, code })}`,
})

const api = {
  mexericaDrive: driveAnswer,
  mexericaProjects: async (_teamId: string, raw: ProjectOperation) => {
    if (raw.kind === 'capabilities')
      return {
        ok: true,
        value: {
          projects: 1,
          projectsArea: 1,
          projectManagement: 0,
          projectNotes: 0,
          sealedProjectNotes: 0,
          deliverables: screen === 'noserver' ? 0 : 1,
          deliverableComments: params.has('nocomments') ? 0 : 1,
          deliverableHistory: params.has('nohistory') ? 0 : 1,
          deliverableApprovals: params.has('nohistory') ? 0 : 1,
          deliverableShortcuts: params.has('noshortcuts') ? 0 : 1,
        },
      }
    if (raw.kind === 'list') return { ok: true, value: { projects: [project] } }
    if (raw.kind === 'area') return { ok: true, value: area }
    const op = raw as DeliverablesOperation

    if (op.kind === 'deliverables') {
      if (screen === 'empty') return { ok: true, value: { items: [] } }
      if (screen === 'loading') return new Promise(() => undefined)
      if (screen === 'error') return failure(500, 'internal', 'Internal error')
      if (screen === 'denied') return failure(404, 'project_not_found', 'Not found')
      const summaries = items.map(({ content: _content, ...summary }) => summary)

      if (screen === 'limit') {
        const extra = Array.from({ length: 215 - summaries.length }, (_, index) => ({
          id: `30000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          projectId: PROJECT_ID,
          folder: 'Campanhas',
          kind: 'plan' as const,
          title: `Plano de campanha ${String(index + 1).padStart(3, '0')}`,
          status: 'todo' as const,
          link: null,
          source: author('demo'),
          revision: 1,
          createdAt: now,
          updatedAt: now,
          canManage: true,
        }))

        return { ok: true, value: { items: [...summaries, ...extra] } }
      }

      return {
        ok: true,
        value: {
          items: summaries.filter(
            (item) =>
              (!op.filter?.kind || item.kind === op.filter.kind) &&
              (!op.filter?.status || item.status === op.filter.status),
          ),
        },
      }
    }
    if (op.kind === 'deliverable') {
      if (screen === 'readfail' && op.deliverableId === FILE_ID)
        return failure(403, 'forbidden', 'Forbidden')
      const found = items.find((entry) => entry.id === op.deliverableId)
      const item =
        screen === 'big' && found?.id === PLAN_ID
          ? { ...found, content: 'a'.repeat(51 * 1024 * 1024) }
          : found

      return item
        ? { ok: true, value: { item: screen === 'viewer' ? { ...item, canManage: false } : item } }
        : failure(404, 'deliverable_not_found', 'Not found')
    }
    if (op.kind === 'updateDeliverable') {
      if (params.has('conflict'))
        return failure(
          409,
          'deliverable_changed',
          'The deliverables changed elsewhere; refresh and retry',
        )
      const index = items.findIndex((entry) => entry.id === op.deliverableId)

      if (index === -1) return failure(404, 'deliverable_not_found', 'Not found')
      const updated: Deliverable = {
        ...items[index]!,
        ...op.changes,
        revision: items[index]!.revision + 1,
        updatedAt: new Date().toISOString(),
      }

      items[index] = updated

      return { ok: true, value: { item: updated } }
    }
    if (op.kind === 'removeDeliverable') return { ok: true, value: {} }
    if (op.kind === 'deliverableComments' && params.has('commentsfail'))
      return failure(500, 'internal', 'Internal error')
    const commented = commentAnswer(op, screen)

    if (commented) return commented
    const shortcut = shortcutAnswer(op)

    if (shortcut) return shortcut
    const history = historyAnswer(op, screen)

    if (history) return history
    if (op.kind === 'createDeliverable') {
      const created: Deliverable = {
        id: '29999999-9999-4999-8999-999999999999',
        projectId: PROJECT_ID,
        folder: op.draft.folder ?? '',
        kind: op.draft.kind,
        title: op.draft.title,
        status: op.draft.status ?? 'todo',
        link: op.draft.link ?? null,
        source: author('demo'),
        revision: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        canManage: true,
        content: op.draft.content ?? '',
      }

      items.unshift(created)

      return { ok: true, value: { item: created } }
    }

    return { ok: true, value: {} }
  },
  mexericaSaveDeliverablesZip: async () =>
    screen === 'zipping' ? new Promise(() => undefined) : { saved: screen === 'saved' },
  mexericaPlugins: async () => ({ destinations: [], plans: [], providers: [], features: [] }),
  agentListConversations: async () => ({ conversations, nextCursor: null }),
  agentStart: () => (params.has('asking') ? new Promise(() => undefined) : Promise.resolve()),
  atlasListTeamMembers: async () => [
    { id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' },
    { id: 'bia', name: 'Bia', username: 'bia', email: 'bia@example.invalid' },
  ],
}

Object.assign(window, { api })
const { queryClient } = await import('../../src/lib/query/client')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { DeliverablesPage } =
  await import('../../src/mexerica/projects-area/deliverables/DeliverablesPage')
const { DeliverablePage } =
  await import('../../src/mexerica/projects-area/deliverables/DeliverablePage')
const { DriveView } = await import('../../src/mexerica/drive/DriveView')
const { DeliverableCard } =
  await import('../../src/mexerica/projects-area/deliverables/DeliverableCard')
const { readDeliverableCard } =
  await import('../../src/mexerica/projects-area/deliverables/deliverableCard')
const { ProjectsPage } = await import('../../src/mexerica/projects-area/ProjectsPage')
const { DeliverableHistoryPage } =
  await import('../../src/mexerica/projects-area/deliverables/DeliverableHistory')
const { DeliverableTrashPage } =
  await import('../../src/mexerica/projects-area/deliverables/DeliverableTrash')

await import('@fontsource-variable/nunito')
await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const DETAIL: Record<string, string> = {
  readonly: SPEC_ID,
  file: FILE_ID,
  walkthrough: WALKTHROUGH_ID,
  review: REVIEW_ID,
}
const LIST = [
  'list',
  'empty',
  'loading',
  'error',
  'denied',
  'noserver',
  'group',
  'groupempty',
  'limit',
  'zipping',
  'saved',
  'readfail',
  'big',
  'trash',
  'trashempty',
]

if (screen === 'group' || screen === 'groupempty')
  (await import('../../src/mexerica/projects-area/deliverables/navigation')).openGroupDeliverables(
    TEAM,
    PROJECT_ID,
    screen === 'group' ? ['demo-task-guia', 'demo-task-sem-guia'] : ['demo-sem-entregaveis'],
    screen === 'group' ? 'Entrega da vitrine' : 'Lançamento',
  )

export function Demo() {
  return (
    <div className="flex min-h-screen bg-appBg text-main">
      <main
        style={{ height: 'calc(100vh - 1rem)' }}
        className="m-2 flex flex-1 flex-col overflow-hidden rounded-2xl border border-main bg-main"
      >
        {subpage === 'history' ? (
          <DeliverableHistoryPage
            teamId={TEAM}
            projectId={PROJECT_ID}
            deliverableId={DETAIL[screen] ?? PLAN_ID}
            onOpenConversation={() => undefined}
          />
        ) : subpage === 'trash' ? (
          <DeliverableTrashPage teamId={TEAM} projectId={PROJECT_ID} />
        ) : screen === 'drive' ? (
          <DriveView
            teamId={TEAM}
            userId="demo"
            page="team.drive"
            documentId=""
            rail
            onNavigate={() => undefined}
            onOpenConversation={() => undefined}
          />
        ) : screen === 'card' ? (
          <div className="p-6">
            <DeliverableCard teamId={TEAM} {...readDeliverableCard(CARD_PART)!} />
          </div>
        ) : screen === 'task' ? (
          <ProjectsPage
            teamId={TEAM}
            filter={`${PROJECT_ID}/${GROUP_ID}`}
            onFilterChange={() => undefined}
            onOpenConversation={() => undefined}
            onOpenAgentChat={() => undefined}
          />
        ) : LIST.includes(screen) ? (
          <DeliverablesPage teamId={TEAM} projectId={PROJECT_ID} />
        ) : (
          <DeliverablePage
            teamId={TEAM}
            projectId={PROJECT_ID}
            deliverableId={DETAIL[screen] ?? PLAN_ID}
            onOpenConversation={() => undefined}
          />
        )}
      </main>
    </div>
  )
}

createRoot(document.getElementById('root') ?? document.body).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider
      value={{ id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' }}
    >
      <ToastProvider>
        <Demo />
      </ToastProvider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)
