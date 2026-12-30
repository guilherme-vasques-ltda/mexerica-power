import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Deliverable, DeliverablesOperation, DeliverableSummary } from './contract'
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
const owner = 'owner'
const bia = 'bia'
const opened: string[] = []
const messages: string[] = []
const ops: DeliverablesOperation[] = []
const at = '2026-12-19T18:00:00.000Z'
const started: {
  streamId: string
  sessionId: string
  teamId?: string
  messages: { parts?: { text?: string }[] }[]
}[] = []
const mine = {
  teamId: team,
  isOwner: true,
  readOnly: false,
  generalAccess: 'none',
  owner: { id: owner },
}
const conversations = [
  {
    sessionId: 's1',
    title: 'Ana',
    ...mine,
    mexericaProjectId: projectId,
    agentRuntime: 'claude-code',
    lastActiveAt: at,
    createdAt: at,
  },
  {
    sessionId: 's2',
    title: 'Lívia',
    ...mine,
    mexericaProjectId: projectId,
    agentRuntime: 'codex',
    lastActiveAt: at,
    createdAt: at,
  },
  {
    sessionId: 's3',
    title: 'Bot incluído',
    ...mine,
    mexericaProjectId: projectId,
    agentRuntime: 'mexerica-engine',
    lastActiveAt: at,
    createdAt: at,
  },
]
let conversationMoved = false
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
let items: Deliverable[] = []
let nextId = '00000000-0000-4000-8000-000000000003'
let listFailure: { status: number; code: string; message: string } | null = null
let capabilities: Record<string, number> = {
  projects: 1,
  area: 1,
  deliverables: 1,
}

const errorResponse = (status: number, code: string, message: string): ProjectResponse => ({
  ok: false,
  status,
  message: `__ATLAS_API_ERROR__${JSON.stringify({ message, code })}`,
})
const item = (
  id: string,
  over: Partial<Deliverable> & Pick<Deliverable, 'title' | 'kind' | 'status' | 'folder'>,
): Deliverable => ({
  id,
  projectId,
  link: null,
  source: { by: 'person', userId: owner },
  revision: 2,
  createdAt: at,
  updatedAt: at,
  canManage: true,
  content: `${over.title}\n\nTexto do entregável.`,
  ...over,
})
const seed = (): Deliverable[] => [
  item('10000000-0000-4000-8000-000000000001', {
    title: 'Plano da vitrine',
    kind: 'plan',
    status: 'in_progress',
    folder: 'documentos',
    source: { by: 'person', userId: owner, sessionId: 's1' },
  }),
  item('10000000-0000-4000-8000-000000000002', {
    title: 'Especificação da API',
    kind: 'spec',
    status: 'done',
    folder: 'documentos',
    source: { by: 'person', userId: bia },
  }),
  item('10000000-0000-4000-8000-000000000003', {
    title: 'Página de vendas',
    kind: 'file',
    status: 'todo',
    folder: 'documentos',
    link: 'https://example.com/vendas',
    source: { by: 'bot', userId: 'bot-1', botId: 's2', sessionId: 's2' },
  }),
  item('10000000-0000-4000-8000-000000000004', {
    title: 'Revisão de dezembro',
    kind: 'review',
    status: 'done',
    folder: 'revisoes',
    source: { by: 'bot', userId: 'bot-1', sessionId: 's3' },
  }),
  item('10000000-0000-4000-8000-000000000005', {
    title: 'Guia do que mudou',
    kind: 'walkthrough',
    status: 'todo',
    folder: 'revisoes',
    source: { by: 'person', userId: owner, sessionId: 's2' },
  }),
  item('10000000-0000-4000-8000-000000000006', {
    title: 'Checklist de lançamento',
    kind: 'task',
    status: 'in_progress',
    folder: 'revisoes',
    source: { by: 'person', userId: bia },
  }),
]
const summaries = (): DeliverableSummary[] =>
  items.map(({ content: _content, ...summary }) => summary)
const filterItems = (op: Extract<DeliverablesOperation, { kind: 'deliverables' }>) =>
  summaries().filter(
    (entry) =>
      (!op.filter?.kind || entry.kind === op.filter.kind) &&
      (!op.filter?.status || entry.status === op.filter.status) &&
      (!op.filter?.folder || entry.folder === op.filter.folder),
  )

let tell: (event: unknown) => void = () => {}

Object.assign(dom, {
  api: {
    agentListConversations: async () => ({ conversations, nextCursor: null }),
    agentGetConversation: async (id: string) => {
      const row = conversations.find(({ sessionId }) => sessionId === id)!

      return conversationMoved ? { ...row, mexericaProjectId: 'different' } : row
    },
    onAgentEvent: (listener: (event: unknown) => void) => {
      tell = listener

      return () => {}
    },
    agentStart: async (args: (typeof started)[number]) => {
      started.push(args)
      tell({ streamId: args.streamId, event: { type: 'queued' } })
    },
    mexericaProjects: async (_teamId: string, raw: ProjectOperation): Promise<ProjectResponse> => {
      if (raw.kind === 'capabilities') return { ok: true, value: capabilities }
      if (raw.kind === 'list') return { ok: true, value: { projects: [project] } }
      const op = raw as DeliverablesOperation

      ops.push(op)
      if (op.kind === 'deliverables') {
        if (listFailure) {
          const failure = listFailure

          listFailure = null

          return errorResponse(failure.status, failure.code, failure.message)
        }

        return { ok: true, value: { items: filterItems(op) } }
      }
      if (op.kind === 'createDeliverable') {
        const draft = op.draft
        const created = item(nextId, {
          title: draft.title,
          kind: draft.kind,
          folder: draft.folder ?? '',
          status: draft.status ?? 'todo',
          link: draft.link ?? null,
          content: draft.content ?? '',
          revision: 1,
          source: { by: 'person', userId: owner },
        })

        created.projectId = projectId
        items = [created, ...items]

        return { ok: true, value: { item: created } }
      }

      return { ok: true, value: {} }
    },
  },
})

mock.module('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: owner }) }))
mock.module('../../../lib/bindingAccess', () => ({
  useTeamMembers: () => [{ id: bia, name: 'Bia', username: 'bia', email: '', removedAt: null }],
  memberDisplayName: (member: { name: string }) => member.name,
}))
mock.module('../../../components/ui/select', () => ({
  AppSelect: (props: {
    ariaLabel: string
    value: string
    options: { value: string; label: string }[]
    onValueChange: (value: string) => void
  }) =>
    createElement(
      'select',
      {
        'aria-label': props.ariaLabel,
        value: props.value,
        onChange: (event: { target: { value: string } }) => props.onValueChange(event.target.value),
      },
      props.options.map((option) =>
        createElement('option', { key: option.value, value: option.value }, option.label),
      ),
    ),
}))
mock.module('../../../components/ui/toast', () => ({
  toast: {
    success: (text: string) => messages.push(text),
    error: (text: string) => messages.push(text),
    apiError: (title: string) => messages.push(title),
  },
}))
mock.module('../../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { claimComposerDrafts, composerDraftKey } =
  await import('../../../components/agent/panel/composerDrafts')
const { takeDraftLinks } = await import('../../draft-links/pendingLinks')
const { deliverableMentionUrl } = await import('./mention')
const { DeliverablesPage } = await import('./DeliverablesPage')
const { clearGroupDeliverablesFilter, openGroupDeliverables } = await import('./navigation')

function button(view: { container: Element }, label: string) {
  const match = [...dom.document.querySelectorAll('button')].find(
    (entry) => entry.textContent?.trim() === label,
  )

  assert.ok(match, `Missing ${label} in ${view.container.textContent}`)

  return match
}
async function settle(check: () => boolean, what: string) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (check()) return
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  }
  throw new Error(`Timed out waiting for ${what}`)
}
async function mount() {
  claimComposerDrafts(owner)
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(createElement(DeliverablesPage, { teamId: team, projectId }))
  })

  return {
    container,
    close: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}
async function choose(view: { container: Element }, label: string, value: string) {
  const select = (
    label === 'Escolha uma conversa' ? dom.document : view.container
  ).querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)

  assert.ok(select, `Missing select ${label}`)
  await act(async () => {
    select.value = value
    select.dispatchEvent(new dom.Event('change', { bubbles: true }) as never)
  })
}
async function type(view: { container: Element }, selector: string, value: string) {
  const field = view.container.querySelector(selector)
  const proto =
    field instanceof dom.HTMLTextAreaElement ? dom.HTMLTextAreaElement : dom.HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set

  assert.ok(field && setter, `Missing field ${selector}`)
  await act(async () => {
    setter.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })
}

afterEach(() => {
  queryClient.clear()
  items = []
  nextId = '00000000-0000-4000-8000-000000000003'
  listFailure = null
  capabilities = { projects: 1, area: 1, deliverables: 1 }
  opened.length = 0
  messages.length = 0
  ops.length = 0
  started.length = 0
  conversationMoved = false
  takeDraftLinks(composerDraftKey(team, 's1'))
  takeDraftLinks(composerDraftKey(team, 's2'))
  clearGroupDeliverablesFilter()
})

test('lists the deliverables in folders and filters by type and status', async () => {
  items = seed()
  const view = await mount()

  try {
    await settle(() => (view.container.textContent ?? '').includes('Plano da vitrine'), 'the list')
    const sections = [...view.container.querySelectorAll('section')]

    assert.deepEqual(
      sections.map((section) => section.getAttribute('aria-label')),
      ['documentos', 'revisoes'],
    )
    assert.match(sections[0]?.textContent ?? '', /documentos3/)
    assert.match(sections[1]?.textContent ?? '', /revisoes3/)
    assert.match(view.container.textContent ?? '', /Você/)
    assert.match(view.container.textContent ?? '', /Bia/)
    assert.match(view.container.textContent ?? '', /Agente/)

    await choose(view, 'Tipo', 'plan')
    await settle(() => view.container.querySelectorAll('section').length === 1, 'the type filter')
    assert.match(view.container.textContent ?? '', /Plano da vitrine/)
    assert.doesNotMatch(view.container.textContent ?? '', /Revisão de dezembro/)
    assert.deepEqual(ops.at(-1), {
      kind: 'deliverables',
      projectId,
      filter: { kind: 'plan' },
    })

    await choose(view, 'Estado', 'done')
    await settle(
      () => (view.container.textContent ?? '').includes('Nenhum entregável com esse filtro.'),
      'the empty filtered state',
    )
    assert.deepEqual(ops.at(-1), {
      kind: 'deliverables',
      projectId,
      filter: { kind: 'plan', status: 'done' },
    })
    await act(async () => button(view, 'Limpar filtros').click())
    await settle(
      () => view.container.querySelectorAll('section').length === 2,
      'the cleared filters',
    )
    assert.ok(view.container.textContent?.includes('Revisão de dezembro'))
  } finally {
    await view.close()
  }
})

test('an empty project invites the first deliverable and creates it', async () => {
  const view = await mount()

  try {
    await settle(
      () => (view.container.textContent ?? '').includes('Novo entregável'),
      'the first-use empty state',
    )
    assert.ok(view.container.textContent?.includes('Ainda não há entregáveis neste projeto.'))
    assert.ok(view.container.textContent?.includes('Crie o primeiro ou peça a um Agente.'))
    assert.equal(view.container.textContent?.includes('aparecem aqui'), false)
    await act(async () => button(view, 'Novo entregável').click())
    assert.ok(view.container.querySelector('h1')?.textContent)
    const create = () =>
      [...view.container.querySelectorAll('button')].find(
        (entry) => entry.textContent?.trim() === 'Criar entregável',
      )

    assert.equal(create()?.disabled, true)
    assert.ok(view.container.textContent?.includes('Preencha o título para criar'))
    assert.ok(view.container.textContent?.includes('Use # para títulos e - para listas.'))
    await type(view, 'input[aria-label="Título"]', 'Plano novo')
    assert.equal(view.container.textContent?.includes('Preencha o título para criar'), false)
    await type(view, 'input[aria-label="Pasta"]', 'documentos/v2')
    await type(view, 'textarea[aria-label="Texto"]', '# Olá')
    await act(async () => create()!.click())
    await settle(() => opened.length === 1, 'the new deliverable page')
    assert.deepEqual(ops.at(-1), {
      kind: 'createDeliverable',
      projectId,
      draft: {
        kind: 'plan',
        title: 'Plano novo',
        folder: 'documentos/v2',
        status: 'todo',
        content: '# Olá',
      },
    })
    assert.match(opened[0] ?? '', new RegExp(`/projects/${projectId}/deliverables/${nextId}`))
    assert.deepEqual(messages, [])
  } finally {
    await view.close()
  }
})

test('a list that failed says so and loads again when asked', async () => {
  items = seed()
  listFailure = { status: 500, code: 'internal_error', message: 'Something went wrong' }
  const view = await mount()

  try {
    await settle(
      () =>
        (view.container.textContent ?? '').includes('Não foi possível carregar os entregáveis.'),
      'the failure',
    )
    await act(async () => button(view, 'Tentar de novo').click())
    await settle(
      () => (view.container.textContent ?? '').includes('Plano da vitrine'),
      'the retried list',
    )
    assert.equal(ops.filter((op) => op.kind === 'deliverables' && !op.filter?.kind).length, 2)
  } finally {
    await view.close()
  }
})

test('a missing project says the person has no access instead of failing', async () => {
  listFailure = { status: 404, code: 'project_not_found', message: 'Project not found' }
  const view = await mount()

  try {
    await settle(
      () => (view.container.textContent ?? '').includes('Você não tem acesso a este projeto.'),
      'the access message',
    )
    assert.equal(
      [...view.container.querySelectorAll('button')].some(
        (entry) => entry.textContent?.trim() === 'Novo entregável',
      ),
      false,
    )
  } finally {
    await view.close()
  }
})

test('a group link narrows the list to its conversations and can be widened again', async () => {
  items = seed()
  openGroupDeliverables(team, projectId, ['s1', 's2'], 'Front end')
  assert.match(opened[0] ?? '', new RegExp(`/projects/${projectId}/deliverables`))
  opened.length = 0
  const view = await mount()

  try {
    await settle(
      () => (view.container.textContent ?? '').includes('Mostrando entregáveis de Front end'),
      'the group filter',
    )
    assert.ok(view.container.textContent?.includes('Plano da vitrine'))
    assert.ok(view.container.textContent?.includes('Página de vendas'))
    assert.ok(view.container.textContent?.includes('Guia do que mudou'))
    assert.equal(view.container.textContent?.includes('Especificação da API'), false)
    assert.equal(view.container.textContent?.includes('Revisão de dezembro'), false)
    assert.equal(view.container.textContent?.includes('Checklist de lançamento'), false)
    await act(async () => button(view, 'Ver tudo').click())
    await settle(
      () => view.container.textContent?.includes('Especificação da API') === true,
      'the full list',
    )
    assert.equal(
      (view.container.textContent ?? '').includes('Mostrando entregáveis de Front end'),
      false,
    )
  } finally {
    await view.close()
  }
})

test('each deliverable offers the delivery summary of its conversation, and hides it for the included AI', async () => {
  items = seed()
  const view = await mount()

  try {
    await settle(() => button(view, 'Ver guia do que mudou') !== undefined, 'the summary action')
    assert.ok(button(view, 'Pedir guia do que mudou'))
    const rows = [...view.container.querySelectorAll('li')]
    const rowOf = (title: string) => rows.find((row) => row.textContent?.includes(title))
    const summaryButtons = (title: string) =>
      [...(rowOf(title)?.querySelectorAll('button') ?? [])].filter((entry) =>
        /(Ver|Pedir) guia do que mudou/u.test(entry.textContent ?? ''),
      )

    assert.equal(
      summaryButtons('Página de vendas')[0]?.textContent?.trim(),
      'Ver guia do que mudou',
    )
    assert.equal(
      summaryButtons('Plano da vitrine')[0]?.textContent?.trim(),
      'Pedir guia do que mudou',
    )
    assert.equal(summaryButtons('Revisão de dezembro').length, 0)
    assert.equal(summaryButtons('Guia do que mudou').length, 0)

    await act(async () => button(view, 'Ver guia do que mudou').click())
    assert.match(
      opened[0] ?? '',
      new RegExp(`/projects/${projectId}/deliverables/10000000-0000-4000-8000-000000000005$`),
    )
    await act(async () => button(view, 'Pedir guia do que mudou').click())
    await settle(() => started.length === 1, 'the request to the Agente')
    assert.equal(started[0]?.sessionId, 's1')
    assert.equal(started[0]?.teamId, team)
    assert.equal(
      started[0]?.messages[0]?.parts?.[0]?.text,
      'Crie o guia do que mudou nesta entrega, na área de Entregáveis do projeto.',
    )
    assert.deepEqual(messages, ['Guia do que mudou pedido ao Agente.'])
  } finally {
    await view.close()
  }
})

test('an older server says deliverables are not available yet', async () => {
  const message = 'Os Entregáveis ainda não estão disponíveis neste servidor.'

  capabilities = { projects: 1, area: 1 }
  const view = await mount()

  try {
    await settle(
      () => (view.container.textContent ?? '').includes(message),
      'the unavailable message',
    )
    assert.ok(view.container.textContent?.includes(message))
  } finally {
    await view.close()
  }
})

test('search combines title and available creator without leaving the group filter', async () => {
  items = seed()
  openGroupDeliverables(team, projectId, ['s1', 's2'], 'Front end')
  const view = await mount()

  try {
    await settle(() => view.container.textContent?.includes('Lívia') === true, 'the Agent name')
    await type(view, 'input[type="search"]', 'livia vendas')
    assert.match(view.container.textContent ?? '', /Página de vendas/)
    assert.equal([...view.container.querySelectorAll('li')].length, 1)
    await type(view, 'input[type="search"]', 'vendas lívia')
    assert.match(view.container.textContent ?? '', /Página de vendas/)
    await type(view, 'input[type="search"]', 'revisao')
    assert.doesNotMatch(view.container.textContent ?? '', /Revisão de dezembro/)
    assert.match(view.container.textContent ?? '', /Nenhum entregável com esse filtro/)
    assert.equal(button(view, 'Baixar tudo (.zip)').disabled, true)
  } finally {
    await view.close()
  }
})

async function checkRow(view: { container: Element }, title: string) {
  const toggle = view.container.querySelector<HTMLElement>(
    `[role="checkbox"][aria-label="Selecionar ${title}"]`,
  )

  assert.ok(toggle, title)
  await act(async () => toggle.click())
}

test('prepares only the selected visible deliverable links in a private project draft', async () => {
  capabilities.deliverableMentions = 1
  items = seed()
  const view = await mount()

  try {
    await settle(() => view.container.textContent?.includes('Plano da vitrine') === true, 'rows')
    await checkRow(view, 'Plano da vitrine')
    await checkRow(view, 'Página de vendas')
    await checkRow(view, 'Checklist de lançamento')
    await type(view, 'input[type="search"]', 'da')
    await act(async () => button(view, 'Juntar ao rascunho').click())
    await choose(view, 'Escolha uma conversa', 's1')
    await act(async () => button(view, 'Abrir conversa').click())
    await settle(() => opened.length === 1, 'the selected conversation')

    assert.deepEqual(takeDraftLinks(composerDraftKey(team, 's1')), [
      deliverableMentionUrl(team, projectId, items[0]!.id),
      deliverableMentionUrl(team, projectId, items[2]!.id),
    ])
    assert.deepEqual(takeDraftLinks(composerDraftKey(team, 's2')), [])
    assert.match(opened[0] ?? '', /\/agent\/s1$/)
    assert.deepEqual(started, [])
  } finally {
    await view.close()
  }
})

test('refuses to seed the conversation if it moved to another project', async () => {
  capabilities.deliverableMentions = 1
  items = seed()
  const view = await mount()

  try {
    await settle(() => view.container.textContent?.includes('Plano da vitrine') === true, 'rows')
    await checkRow(view, 'Plano da vitrine')
    await act(async () => button(view, 'Juntar ao rascunho').click())
    await choose(view, 'Escolha uma conversa', 's1')
    conversationMoved = true
    await act(async () => button(view, 'Abrir conversa').click())
    assert.equal(messages.length, 1)
    assert.deepEqual(takeDraftLinks(composerDraftKey(team, 's1')), [])
    assert.deepEqual(opened, [])
  } finally {
    await view.close()
  }
})
