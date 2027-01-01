import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import { followTaskState } from '../../../backend/src/mexerica/agenda/follow-task-state'

import type { Block, Item, Operation, Request } from '../../src/mexerica/personal-tasks/contract'

const params = new URLSearchParams(location.search)
const light = params.get('theme') === 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
document.documentElement.classList.add(light ? 'light' : 'dark')

const zone = 'UTC'
const item = (id: string, title: string, extra: Partial<Item> = {}): Item => ({
  id,
  rev: 1,
  title,
  listId: 'inbox',
  priority: 'none',
  due: null,
  completedAt: null,
  ...extra,
})
const at = (date: string, time: string) => ({
  date,
  time,
  zone,
  instant: new Date(`${date}T${time}:00Z`).toISOString(),
})
const block = (id: string, taskId: string, date: string, time: string, minutes: number): Block => ({
  id,
  rev: 1,
  taskId,
  ...at(date, time),
  minutes,
  status: 'open',
})
const store = {
  revision: 3,
  lists: [],
  items: [
    item('a', 'Preparar proposta da Padaria Trigo Bom', {
      due: { date: '2026-12-23' },
      priority: 'high',
      notes: 'Levar os preços novos de farinha.',
    }),
    item('b', 'Revisar o catálogo de janeiro', { due: { date: '2026-12-22' } }),
    item('c', 'Ligar para o contador'),
    item('d', 'Montar o cardápio de Natal', { due: { date: '2026-12-26' } }),
    item('e', 'Enviar a nota fiscal', { due: { date: '2026-12-24' } }),
  ] as Item[],
  blocks: [
    block('b1', 'a', '2026-12-22', '15:00', 60),
    block('b2', 'a', '2026-12-23', '09:00', 90),
    block('b3', 'b', '2026-12-24', '10:00', 30),
    block('b4', 'd', '2026-12-24', '16:00', 60),
    block('b5', 'd', '2026-12-24', '14:00', 60),
    block('b6', 'c', '2026-12-24', '11:00', 45),
  ] as Block[],
}

function apply(op: Operation) {
  const rev = ++store.revision

  if (op.kind === 'block.create')
    store.blocks.push({
      id: op.id,
      rev,
      taskId: op.taskId,
      ...at(op.start.date, op.start.time),
      minutes: op.minutes,
      status: 'open',
    })
  else if (op.kind === 'block.move')
    store.blocks = store.blocks.map((b) =>
      b.id === op.id ? { ...b, ...at(op.start.date, op.start.time), minutes: op.minutes, rev } : b,
    )
  else if (op.kind === 'block.delete') store.blocks = store.blocks.filter((b) => b.id !== op.id)
  else if (op.kind === 'item.complete' || op.kind === 'item.reopen') {
    const task = store.items.find((i) => i.id === op.id)!
    const now = new Date().toISOString()
    const done = op.kind === 'item.complete'
    const changes = followTaskState(
      store.blocks.map((b) => ({ ...b, updatedAt: task.completedAt ?? '' })),
      {
        taskId: op.id,
        from: done ? 'open' : 'done',
        to: done ? 'done' : 'open',
        at: now,
        ...(task.completedAt && { doneAt: task.completedAt }),
      },
      new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date()),
    )

    task.completedAt = done ? now : null
    task.rev = rev
    for (const change of changes)
      store.blocks =
        change.kind === 'remove'
          ? store.blocks.filter((b) => b.id !== change.id)
          : store.blocks.map((b) => (b.id === change.id ? { ...b, status: change.status } : b))
  }

  return { revision: rev }
}

function answer(request: Request) {
  if (request.kind === 'apply') return apply(request.operation)
  if (request.kind === 'snapshot')
    return structuredClone({ ...store, ...(params.has('old') && { blocks: undefined }) })

  return {
    personalTasks: true,
    version: 1,
    features: ['details', 'repeat', 'archive', ...(params.has('old') ? [] : ['blocks'])],
  }
}

const known: Record<string, unknown> = {
  apiUrlSync: () => 'https://exemplo.invalid',
  mexericaPersonalTasks: (_: unknown, request: Request) =>
    Promise.resolve({ ok: true, value: answer(request) }),
  agentListTriggers: () => Promise.resolve([]),
  agentListConversations: () => Promise.resolve([]),
}

Object.assign(window, {
  api: new Proxy(known, {
    get: (target, key: string) =>
      key in target
        ? target[key]
        : key.startsWith('on')
          ? () => () => {}
          : key.endsWith('Sync')
            ? () => undefined
            : () => Promise.resolve(null),
  }),
})

const { queryClient } = await import('../../src/lib/query/client')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { PersonalTasksPage } = await import('../../src/mexerica/personal-tasks/PersonalTasksPage')
const { AutomationCalendarView } =
  await import('../../src/mexerica/calendar/AutomationCalendarView')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const user = { id: 'demo', name: 'Guilherme', email: 'pessoa@exemplo.invalid', username: 'demo' }
const teamId = 'e'.repeat(24)
const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider value={user}>
      <ToastProvider>
        <div className="flex h-screen bg-appBg text-main">
          {params.get('page') === 'agenda' ? (
            <AutomationCalendarView teamId={teamId} userId="demo" onOpenConversation={() => {}} />
          ) : (
            <main className="min-w-0 flex-1">
              <PersonalTasksPage
                scope={{ server: 'https://exemplo.invalid', teamId, userId: 'demo' }}
              />
            </main>
          )}
        </div>
      </ToastProvider>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)
