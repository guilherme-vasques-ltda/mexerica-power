import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ProjectOperation, ProjectResponse } from '../../projects/contract'

// The queries read the age of an answer from this clock.
const realNow = Date.now
let ahead = 0

Date.now = () => realNow() + ahead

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

// Loaded only now: without a window it takes itself for a server and never asks again.
const { notifyManager, QueryClientProvider } = await import('@tanstack/react-query')

notifyManager.setScheduler(queueMicrotask)

const team = 'team-a'
const owner = 'owner'
const projectId = '00000000-0000-4000-8000-000000000001'
const deliverableId = '10000000-0000-4000-8000-000000000001'
const at = '2026-12-19T18:00:00.000Z'
const project = {
  id: projectId,
  name: 'Loja',
  folder: 'Mexerica/loja',
  repos: [],
  instructions: '',
  visibility: 'team' as const,
  memberIds: [],
  createdBy: owner,
  canEdit: true,
  revision: 1,
}
const item = {
  id: deliverableId,
  projectId,
  folder: '',
  kind: 'plan',
  title: 'Plano da vitrine',
  status: 'in_progress',
  link: null,
  source: { by: 'person', userId: owner },
  revision: 1,
  createdAt: at,
  updatedAt: at,
  canManage: true,
  content: 'Texto do plano',
}
const offered: ProjectResponse = {
  ok: true,
  value: {
    projects: 1,
    projectsArea: 1,
    deliverables: 1,
    deliverableMentions: 1,
    deliverableComments: 1,
    deliverableHistory: 1,
    projectWorkflows: 1,
  },
}
const down: ProjectResponse = { ok: false, status: 0, message: 'Projects unavailable' }
const older: ProjectResponse = { ok: false, status: 404, message: 'Not found' }
let capabilities = offered
const asked: string[] = []

Object.assign(dom, {
  api: {
    agentListConversations: async () => ({ conversations: [], nextCursor: null }),
    mexericaProjects: async (_teamId: string, op: ProjectOperation): Promise<ProjectResponse> => {
      const kind = op.kind as string

      asked.push(kind)
      if (kind === 'capabilities') return capabilities
      if (kind === 'list') return { ok: true, value: { projects: [project] } }
      if (kind === 'deliverable') return { ok: true, value: { item } }
      if (kind === 'deliverableComments')
        return { ok: true, value: { items: [], canComment: true, next: null } }

      return { ok: true, value: { items: [], workflows: [], runs: [] } }
    },
  },
})

mock.module('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: owner }) }))
mock.module('../../../lib/bindingAccess', () => ({
  useTeamMembers: () => [],
  memberDisplayName: () => '',
}))
mock.module('../../../components/ui/select', () => ({ AppSelect: () => null }))
mock.module('../../../components/ui/toast', () => ({
  toast: { success: () => undefined, error: () => undefined, apiError: () => undefined },
}))
mock.module('../../../components/agent/MessageResponse', () => ({
  MessageResponse: (props: { children: string }) => createElement('div', null, props.children),
}))
mock.module('../../../app/workspace/openInApp', () => ({ openInApp: () => undefined }))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { projectCapabilitiesQuery } = await import('../../projects/queries')
const { WorkflowsPage } = await import('../workflows/WorkflowsPage')
const { DeliverablePage } = await import('./DeliverablePage')
const { DeliverablesPage } = await import('./DeliverablesPage')

const pause = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)))

async function settle(check: () => boolean, what: string) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (check()) return
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  }
  throw new Error(`Timed out waiting for ${what}`)
}
async function mount(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(createElement(QueryClientProvider, { client: queryClient }, element)),
  )

  return {
    text: () => container.textContent ?? '',
    button: (label: string) =>
      [...container.querySelectorAll('button')].find((entry) => entry.textContent.trim() === label),
    field: () => container.querySelector('input') as unknown as HTMLInputElement | null,
    close: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}
/** The person comes back to the window after this long away. */
async function returnAfter(seconds: number) {
  const before = asked.length

  ahead += seconds * 1000
  await act(async () => {
    dom.dispatchEvent(new dom.Event('focus'))
  })
  await settle(() => asked.slice(before).includes('capabilities'), 'the check to be asked again')
  await pause()
}
const checks = () => asked.filter((kind) => kind === 'capabilities').length
const deliverablesPage = () => createElement(DeliverablesPage, { teamId: team, projectId })
const pages = [
  {
    name: 'Deliverables',
    page: deliverablesPage,
    ready: 'Novo entregável',
    missing: 'Os Entregáveis ainda não estão disponíveis neste servidor.',
  },
  {
    name: 'Workflows',
    page: () => createElement(WorkflowsPage, { teamId: team, projectId }),
    ready: 'Novo fluxo de trabalho',
    missing: 'Os fluxos de trabalho ainda não estão disponíveis neste servidor.',
  },
]

afterEach(() => {
  queryClient.clear()
  capabilities = offered
  asked.length = 0
  ahead = 0
})

test('text typed in a new deliverable outlives a check that fails in the background', async () => {
  const view = await mount(deliverablesPage())

  try {
    await settle(() => view.button('Novo entregável') !== undefined, 'the page')
    await act(async () => view.button('Novo entregável')!.click())
    await act(async () => {
      const field = view.field()!

      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        field,
        'Plano de janeiro',
      )
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    assert.equal(view.field()?.value, 'Plano de janeiro')

    capabilities = down
    await returnAfter(301)
    assert.equal(view.field()?.value, 'Plano de janeiro')
  } finally {
    await view.close()
  }
})

for (const { name, page, ready, missing } of pages) {
  test(`${name}: a failed first check is asked again when the person comes back`, async () => {
    capabilities = down
    const view = await mount(page())

    try {
      await pause()
      assert.equal(view.button(ready), undefined)
      capabilities = offered
      await returnAfter(1)
      assert.ok(view.button(ready), view.text())
    } finally {
      await view.close()
    }
  })

  test(`${name}: a failed check keeps the page, and a server that says no closes it`, async () => {
    const view = await mount(page())

    try {
      await settle(() => view.button(ready) !== undefined, 'the page')
      capabilities = down
      await returnAfter(301)
      assert.ok(view.button(ready), view.text())
      capabilities = older
      await returnAfter(301)
      assert.equal(view.button(ready), undefined)
      assert.ok(view.text().includes(missing), view.text())
    } finally {
      await view.close()
    }
  })

  test(`${name}: an older server, which answers 404, reads as no`, async () => {
    capabilities = older
    const view = await mount(page())

    try {
      await pause()
      assert.ok(view.text().includes(missing), view.text())
      assert.ok(!asked.includes(name.toLowerCase()))
    } finally {
      await view.close()
    }
  })
}

test('opening a deliverable reuses the check the sidebar already made', async () => {
  await queryClient.fetchQuery(projectCapabilitiesQuery(team, owner))
  asked.length = 0
  const view = await mount(
    createElement(DeliverablePage, {
      teamId: team,
      projectId,
      deliverableId,
      onOpenConversation: () => undefined,
    }),
  )

  try {
    await settle(() => asked.includes('deliverableComments'), 'the comments to be read')
    await settle(() => view.text().includes('Texto do plano'), 'the text')
    assert.equal(checks(), 0)
  } finally {
    await view.close()
  }
})
