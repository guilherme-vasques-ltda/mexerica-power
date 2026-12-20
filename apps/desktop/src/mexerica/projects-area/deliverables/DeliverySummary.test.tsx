// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Deliverable, DeliverableSummary, DeliverablesOperation } from './contract'
import type { AreaTask } from '../model'
import type { ProjectOperation, ProjectResponse } from '../../projects/contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'pt-BR')
notifyManager.setScheduler(queueMicrotask)

const team = 'team-a'
const projectId = '00000000-0000-4000-8000-000000000001'
const owner = 'ana'
const at = '2026-12-19T18:00:00.000Z'
const opened: string[] = []
const messages: unknown[][] = []
const started: {
  streamId: string
  sessionId: string
  teamId?: string
  locale?: string
  messages: { role?: string; parts?: { type?: string; text?: string }[] }[]
}[] = []
let capability = 1
let summaries: DeliverableSummary[] = []
let startFailure: Error | null = null
const ops: ProjectOperation[] = []

const item = (
  id: string,
  over: Partial<Deliverable> & Pick<Deliverable, 'title' | 'kind' | 'source'>,
): DeliverableSummary => ({
  id,
  projectId,
  folder: 'Revisões',
  status: 'done',
  link: null,
  revision: 1,
  createdAt: at,
  updatedAt: at,
  canManage: true,
  ...over,
})

const GUIDE_OLD = '10000000-0000-4000-8000-000000000011'
const GUIDE_NEW = '10000000-0000-4000-8000-000000000012'

const response = async (raw: ProjectOperation): Promise<ProjectResponse> => {
  ops.push(raw)

  if (raw.kind === 'capabilities')
    return {
      ok: true,
      value: { projects: 1, projectsArea: 1, deliverables: capability },
    }
  const op = raw as DeliverablesOperation

  if (op.kind === 'deliverables')
    return {
      ok: true,
      value: {
        items: summaries.filter(
          (entry) =>
            (!op.filter?.kind || entry.kind === op.filter.kind) &&
            (!op.filter?.status || entry.status === op.filter.status),
        ),
      },
    }

  return { ok: true, value: {} }
}

Object.assign(dom, {
  api: {
    mexericaProjects: (_team: string, raw: ProjectOperation) => response(raw),
    agentStart: async (args: (typeof started)[number]) => {
      started.push(args)
      if (startFailure) throw startFailure
    },
  },
})

mock.module('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: owner }) }))
mock.module('../../../components/ui/select', () => ({
  AppSelect: (props: { ariaLabel: string }) =>
    createElement('select', { 'aria-label': props.ariaLabel }),
}))
mock.module('../../../components/channels/channelParts', () => ({
  ChatIcon: (props: { title: string }) => createElement('i', { 'data-face': props.title }),
}))
mock.module('../../../components/ui/toast', () => ({
  toast: {
    success: (...args: unknown[]) => messages.push(['success', ...args]),
    error: (...args: unknown[]) => messages.push(['error', ...args]),
    apiError: (...args: unknown[]) => messages.push(['apiError', ...args]),
  },
}))
mock.module('../../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { TaskCards } = await import('../views')

const task = (extra: Partial<AreaTask> = {}): AreaTask => ({
  ref: 'task:s1',
  title: 'Ajustar o checkout',
  state: 'done',
  who: 'Nina',
  lastActivityAt: null,
  source: 'native',
  sessionId: 's1',
  projectId,
  agentRuntime: 'claude-code',
  ...extra,
})

async function settle(check: () => boolean, what: string) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (check()) return
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

async function mount(tasks: AreaTask[], summary = { teamId: team, projectId }) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(createElement(TaskCards, { tasks, now: 0, onAct: () => {}, summary }))
  })

  return {
    container,
    close: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}

const button = (view: { container: Element }, label: string) =>
  [...view.container.querySelectorAll('button')].find(
    (entry) => entry.textContent?.trim() === label,
  )

afterEach(() => {
  queryClient.clear()
  opened.length = 0
  messages.length = 0
  started.length = 0
  ops.length = 0
  capability = 1
  summaries = []
  startFailure = null
})

test('a completed task with a guide opens its newest walkthrough', async () => {
  summaries = [
    item(GUIDE_OLD, {
      title: 'Guia antigo',
      kind: 'walkthrough',
      source: { by: 'bot', userId: owner, sessionId: 's1' },
      createdAt: '2026-12-17T12:00:00.000Z',
    }),
    item(GUIDE_NEW, {
      title: 'Guia novo',
      kind: 'walkthrough',
      source: { by: 'bot', userId: owner, sessionId: 's1' },
      createdAt: '2026-12-19T12:00:00.000Z',
    }),
    item('10000000-0000-4000-8000-000000000013', {
      title: 'Outro guia',
      kind: 'walkthrough',
      source: { by: 'bot', userId: owner, sessionId: 's2' },
      createdAt: '2026-12-20T12:00:00.000Z',
    }),
  ]
  const view = await mount([task()])

  try {
    await settle(() => button(view, 'Ver guia do que mudou') !== undefined, 'the summary button')
    assert.equal(
      ops.some(
        (op) =>
          op.kind === 'deliverables' &&
          (op as DeliverablesOperation).filter?.kind === 'walkthrough',
      ),
      true,
    )
    await act(async () => button(view, 'Ver guia do que mudou')!.click())
    assert.equal(opened.length, 1)
    assert.match(opened[0] ?? '', new RegExp(`/projects/${projectId}/deliverables/${GUIDE_NEW}$`))
    assert.equal(started.length, 0)
  } finally {
    await view.close()
  }
})

test('a completed task with no guide asks the Bot in its conversation, in the app language', async () => {
  summaries = [
    item('10000000-0000-4000-8000-000000000014', {
      title: 'Plano da vitrine',
      kind: 'plan',
      source: { by: 'bot', userId: owner, sessionId: 's1' },
    }),
  ]
  const view = await mount([task({ sessionId: 's-ask' })])

  try {
    await settle(() => button(view, 'Pedir guia do que mudou') !== undefined, 'the request button')
    await act(async () => button(view, 'Pedir guia do que mudou')!.click())
    await settle(() => started.length === 1, 'the message to the Bot')
    assert.equal(started[0]?.sessionId, 's-ask')
    assert.equal(started[0]?.teamId, team)
    assert.equal(started[0]?.locale, dom.navigator.language)
    assert.equal(started[0]?.messages[0]?.role, 'user')
    assert.equal(
      started[0]?.messages[0]?.parts?.[0]?.text,
      'Crie o guia do que mudou nesta entrega, na área de Entregáveis do projeto.',
    )
    assert.deepEqual(messages, [['success', 'Guia do que mudou pedido ao Bot.']])
  } finally {
    await view.close()
  }
})

test('the request failure is told in words and the button comes back', async () => {
  startFailure = new Error('offline')
  const view = await mount([task()])

  try {
    await settle(() => button(view, 'Pedir guia do que mudou') !== undefined, 'the request button')
    await act(async () => button(view, 'Pedir guia do que mudou')!.click())
    await settle(() => messages.length === 1, 'the failure toast')
    assert.equal(messages[0]?.[0], 'apiError')
    assert.equal(messages[0]?.[1], 'Não foi possível pedir o guia do que mudou. Tente de novo.')
    assert.equal(button(view, 'Pedir guia do que mudou')?.disabled, false)
  } finally {
    await view.close()
  }
})

test('a Bot on the included AI, a conversation without a project and an older server show nothing', async () => {
  summaries = [
    item(GUIDE_NEW, {
      title: 'Guia do que mudou',
      kind: 'walkthrough',
      source: { by: 'bot', userId: owner, sessionId: 's1' },
    }),
  ]
  const cases: { label: string; tasks: AreaTask[]; set?: () => void; restore: () => void }[] = [
    {
      label: 'built-in AI',
      tasks: [task({ agentRuntime: 'mexerica-engine' })],
      restore: () => undefined,
    },
    {
      label: 'no project',
      tasks: [task({ projectId: undefined })],
      restore: () => undefined,
    },
    {
      label: 'older server',
      tasks: [task()],
      set: () => {
        capability = 0
      },
      restore: () => {
        capability = 1
      },
    },
    {
      label: 'not done',
      tasks: [task({ state: 'working' })],
      restore: () => undefined,
    },
  ]

  for (const item of cases) {
    item.set?.()
    queryClient.clear()
    opened.length = 0
    const view = await mount(item.tasks)

    try {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 40)))
      const text = view.container.textContent ?? ''

      assert.equal(/(Ver|Pedir) guia do que mudou/u.test(text), false, item.label)
    } finally {
      await view.close()
      item.restore()
    }
  }
})

test('a completed task in the list opens its newest guide from the row itself', async () => {
  summaries = [
    item(GUIDE_NEW, {
      title: 'Guia do que mudou',
      kind: 'walkthrough',
      source: { by: 'bot', userId: owner, sessionId: 's1' },
    }),
  ]
  const { TaskRow } = await import('../parts')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(TaskRow, {
        task: task(),
        groups: [{ id: null, name: 'Soltas', tasks: [] }],
        currentGroup: null,
        onAct: () => {},
        onMove: () => {},
        now: 0,
        summary: { teamId: team, projectId },
      }),
    )
  })
  try {
    await settle(
      () => button({ container }, 'Ver guia do que mudou') !== undefined,
      'the summary action in the list',
    )
    await act(async () => button({ container }, 'Ver guia do que mudou')!.click())
    assert.match(opened[0] ?? '', new RegExp(`/projects/${projectId}/deliverables/${GUIDE_NEW}$`))
    assert.equal(started.length, 0)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
