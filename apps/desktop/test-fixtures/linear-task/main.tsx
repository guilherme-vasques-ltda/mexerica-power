// The Linear issue page with made-up data, for screenshots:
// vite --config vite.linear-task-preview.config.mjs, then open
// ?theme=light|dark&style=classic&task=<draft|existing|uncertain|busy|no-bots|no-accounts|old>.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
const task = params.get('task') ?? 'draft'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const refuse = (code: string) =>
  new Error(
    `Error invoking remote method: __ATLAS_API_ERROR__${JSON.stringify({ code, message: '' })}`,
  )
const wait = <T,>(value: T) => new Promise<T>((done) => setTimeout(() => done(value), 300))
const account = (id: string, name: string, source: 'key' | 'oauth' | 'workspace') => ({
  id,
  source,
  name,
  linearUser: 'ana@pomar.example',
  organization: { name: 'Pomar', urlKey: 'pomar' },
  tokenTail: null,
  status: 'active',
  canManage: true,
  bots: [],
  newBots: [],
  createdAt: '2026-12-19T00:00:00.000Z',
})
const accounts =
  task === 'no-accounts'
    ? [account('workspace:equipe', 'Linear da equipe', 'workspace')]
    : [account('oauth:pessoal', 'Pessoal', 'oauth'), account('key:vendas', 'Vendas', 'key')]
const now = Date.now()
const known: Partial<Record<string, (...args: never[]) => unknown>> = {
  atlasGetLinearIssue: () =>
    wait({
      identifier: 'POM-128',
      title: 'Mostrar o horário de entrega no resumo do pedido',
      description:
        'Hoje o cliente só vê o horário de entrega no e-mail. Mostrar também no resumo, logo abaixo do endereço.\n\n- Usar o fuso da loja\n- Mostrar "Hoje" ou "Amanhã" quando couber',
      priority: 2,
      priorityLabel: 'Alta',
      url: 'https://linear.app/pomar/issue/POM-128',
      createdAt: new Date(now - 3 * 86400000).toISOString(),
      updatedAt: new Date(now - 2 * 3600000).toISOString(),
      state: { name: 'A fazer', type: 'unstarted', color: '#94a3b8' },
      assignee: null,
      team: { id: 't1', key: 'POM', name: 'Pomar', url: null },
      labels: [
        { id: 'l1', name: 'Pedidos', color: '#f97316' },
        { id: 'l2', name: 'Melhoria', color: '#22c55e' },
      ],
      project: 'Loja de verão',
      cycle: 'Ciclo 12',
      comments: [
        {
          id: 'c1',
          body: 'Pode usar o mesmo formato da tela de acompanhamento.',
          createdAt: new Date(now - 26 * 3600000).toISOString(),
          author: 'Bruno Lima',
          authorAvatarUrl: null,
        },
      ],
    }),
  mexericaLinearList: () =>
    Promise.resolve({
      version: 1,
      enabled: true,
      capabilities: {
        accounts: true,
        keys: true,
        oauth: true,
        workspace: true,
        grants: true,
        tools: true,
        projectLinks: true,
        links: true,
        ...(task === 'old' ? {} : { linkedTask: 1 }),
      },
      accounts,
    }),
  mexericaLinearTaskPreview: () =>
    wait(
      task === 'existing'
        ? { kind: 'existing', sessionId: 'tarefa-1' }
        : {
            kind: 'draft',
            draft: 'rascunho-ficticio',
            identifier: 'POM-128',
            audience: 'only-you',
            moveIssue: true,
            projects: [
              { id: 'p1', name: 'Loja de verão' },
              { id: 'p2', name: 'Site institucional' },
            ],
            bots:
              task === 'no-bots'
                ? []
                : [
                    { id: 'b1', name: 'Mike' },
                    { id: 'b2', name: 'Revisora' },
                  ],
          },
    ),
  mexericaLinearTaskConfirm: () =>
    task === 'busy'
      ? new Promise((_done, fail) => setTimeout(() => fail(refuse('linear_task_busy')), 300))
      : wait({
          kind: 'started',
          sessionId: 'tarefa-2',
          linear: task === 'uncertain' ? 'uncertain' : 'updated',
        }),
}
const api = new Proxy(known, {
  get:
    (target, key: string) =>
    (...args: never[]) =>
      Promise.resolve(target[key]?.(...args) ?? null),
})

Object.assign(window, { api })
await import('../../src/index.css')
if (params.get('style') === 'classic') {
  await import('../../src/mexerica/theme/classic.css')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
}
const { queryClient } = await import('../../src/lib/query/client')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { LinearIssueView } = await import('../../src/views/LinearIssueView')
const root = document.getElementById('root')
const noop = () => undefined

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <div className="@container flex h-screen flex-col bg-surface-sheet text-main">
        <LinearIssueView
          teamId="demo"
          bindingId="binding-1"
          identifier="POM-128"
          refreshKey={0}
          onLoaded={noop}
          onCount={noop}
          onOpenTask={(id) => {
            document.title = `aberta:${id}`
          }}
        />
      </div>
    </ToastProvider>
  </QueryClientProvider>,
)
