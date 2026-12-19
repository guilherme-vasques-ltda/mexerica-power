// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fictional deliverables for the Entregáveis preview: no account, no service, nothing is sent.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type {
  Deliverable,
  DeliverablesOperation,
} from '../../src/mexerica/projects-area/deliverables/contract'
import type { ProjectOperation } from '../../src/mexerica/projects/contract'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'light' ? 'light' : 'dark'
const screen = params.get('screen') ?? 'list'

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const TEAM = 'demo'
const PROJECT_ID = '11111111-1111-4111-8111-111111111111'
const PLAN_ID = '21111111-1111-4111-8111-111111111111'
const SPEC_ID = '22222222-2222-4222-8222-222222222222'
const FILE_ID = '23333333-3333-4333-8333-333333333333'
const REVIEW_ID = '24444444-4444-4444-8444-444444444444'
const WALKTHROUGH_ID = '25555555-5555-4555-8555-555555555555'
const TASK_ID = '26666666-6666-4666-8666-666666666666'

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

const planContent = `# Plano da vitrine

A vitrine nova precisa mostrar os produtos com o preço e o estoque sempre atualizados.

## O que muda

- Cartão de produto com foto, nome e preço
- Filtro por categoria no topo da página
- Aviso de último estoque quando restarem menos de três peças

## Passos

1. Ajustar a lista de produtos
2. Revisar o texto dos botões
3. Testar no celular

## O que ainda falta

- Confirmar as fotos com a Bia
- Publicar em homologação`

const now = '2026-12-19T18:30:00.000Z'
const author = (userId: string) => ({ by: 'person' as const, userId })

const items: Deliverable[] = [
  {
    id: PLAN_ID,
    projectId: PROJECT_ID,
    folder: 'Documentos',
    kind: 'plan',
    title: 'Plano da vitrine',
    status: 'in_progress',
    link: null,
    source: { ...author('demo'), sessionId: 'demo-plano' },
    revision: 2,
    createdAt: '2026-12-17T14:00:00.000Z',
    updatedAt: now,
    canManage: true,
    content: planContent,
  },
  {
    id: SPEC_ID,
    projectId: PROJECT_ID,
    folder: 'Documentos',
    kind: 'spec',
    title: 'Especificação da API',
    status: 'done',
    link: null,
    source: author('bia'),
    revision: 1,
    createdAt: '2026-12-16T13:00:00.000Z',
    updatedAt: '2026-12-18T17:10:00.000Z',
    canManage: false,
    content: '# Especificação da API\n\nOs pedidos chegam pelo aplicativo e pela página de vendas.',
  },
  {
    id: FILE_ID,
    projectId: PROJECT_ID,
    folder: 'Documentos',
    kind: 'file',
    title: 'Página de vendas',
    status: 'todo',
    link: 'https://example.com/vendas',
    source: { by: 'bot', userId: 'bot-lume', sessionId: 'demo-lume' },
    revision: 1,
    createdAt: '2026-12-15T10:00:00.000Z',
    updatedAt: '2026-12-18T11:00:00.000Z',
    canManage: true,
    content: '',
  },
  {
    id: REVIEW_ID,
    projectId: PROJECT_ID,
    folder: 'Revisões',
    kind: 'review',
    title: 'Revisão de dezembro',
    status: 'done',
    link: null,
    source: { by: 'bot', userId: 'bot-lume', sessionId: 'demo-lume' },
    revision: 3,
    createdAt: '2026-12-10T09:00:00.000Z',
    updatedAt: '2026-12-18T19:30:00.000Z',
    canManage: true,
    content: '# Revisão de dezembro\n\nTudo certo nos pedidos e no cadastro.',
  },
  {
    id: WALKTHROUGH_ID,
    projectId: PROJECT_ID,
    folder: 'Revisões',
    kind: 'walkthrough',
    title: 'Guia do que mudou',
    status: 'todo',
    link: null,
    source: author('demo'),
    revision: 1,
    createdAt: '2026-12-18T15:00:00.000Z',
    updatedAt: '2026-12-18T16:00:00.000Z',
    canManage: true,
    content: '# Guia do que mudou\n\nO checkout agora tem uma etapa a menos.',
  },
  {
    id: TASK_ID,
    projectId: PROJECT_ID,
    folder: 'Revisões',
    kind: 'task',
    title: 'Checklist de lançamento',
    status: 'in_progress',
    link: null,
    source: author('bia'),
    revision: 1,
    createdAt: '2026-12-14T12:00:00.000Z',
    updatedAt: '2026-12-17T18:00:00.000Z',
    canManage: true,
    content: '# Checklist de lançamento\n\n- Conferir as fotos\n- Testar o pagamento',
  },
]

const failure = (status: number, code: string, message: string) => ({
  ok: false,
  status,
  message: `__ATLAS_API_ERROR__${JSON.stringify({ message, code })}`,
})

const api = {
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
          deliverables: 1,
        },
      }
    if (raw.kind === 'list') return { ok: true, value: { projects: [project] } }
    const op = raw as DeliverablesOperation

    if (op.kind === 'deliverables') {
      if (screen === 'empty') return { ok: true, value: { items: [] } }
      const summaries = items.map(({ content: _content, ...summary }) => summary)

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
      const item = items.find((entry) => entry.id === op.deliverableId)

      return item
        ? { ok: true, value: { item } }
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

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const DETAIL: Record<string, string> = { readonly: SPEC_ID, file: FILE_ID }

export function Demo() {
  return (
    <div className="flex min-h-screen bg-appBg text-main">
      <main className="m-2 flex h-[calc(100vh-1rem)] flex-1 flex-col overflow-hidden rounded-2xl border border-main bg-main">
        {screen === 'list' || screen === 'empty' ? (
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
