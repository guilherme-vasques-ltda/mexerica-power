import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Deliverable, DeliverablesOperation } from './contract'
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
const deliverableId = '10000000-0000-4000-8000-000000000001'
const owner = 'owner'
const bia = 'bia'
const opened: string[] = []
const messages: string[] = []
const ops: DeliverablesOperation[] = []
const conversations: string[] = []
const external: string[] = []
const copied: string[] = []
const at = '2026-12-19T18:00:00.000Z'
const started: {
  streamId: string
  sessionId: string
  teamId?: string
  messages: { parts?: { text?: string }[] }[]
}[] = []
const sessionRows = [
  {
    sessionId: 's-1',
    title: 'Ana',
    mexericaProjectId: projectId,
    agentRuntime: 'claude-code',
    lastActiveAt: at,
    createdAt: at,
  },
]
let walkthroughs: Deliverable[] = []

Object.defineProperty(dom.navigator, 'clipboard', {
  configurable: true,
  value: {
    writeText: async (text: string) => {
      copied.push(text)
    },
  },
})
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
const baseItem = (): Deliverable => ({
  id: deliverableId,
  projectId,
  folder: 'documentos',
  kind: 'plan',
  title: 'Plano da vitrine',
  status: 'in_progress',
  link: null,
  source: { by: 'person', userId: owner, sessionId: 's-1' },
  revision: 2,
  createdAt: at,
  updatedAt: at,
  canManage: true,
  content: '# Plano\n\nPrimeiro passo.',
})
let item: Deliverable = baseItem()
let readFailure: { status: number; code: string; message: string } | null = null
let updateFailure: { status: number; code: string; message: string } | null = null

const errorResponse = (status: number, code: string, message: string): ProjectResponse => ({
  ok: false,
  status,
  message: `__ATLAS_API_ERROR__${JSON.stringify({ message, code })}`,
})

let tell: (event: unknown) => void = () => {}

Object.assign(dom, {
  api: {
    appOpenExternal: async (url: string) => {
      external.push(url)
    },
    agentListConversations: async () => ({ conversations: sessionRows, nextCursor: null }),
    onAgentEvent: (listener: (event: unknown) => void) => {
      tell = listener

      return () => {}
    },
    agentStart: async (args: (typeof started)[number]) => {
      started.push(args)
      tell({ streamId: args.streamId, event: { type: 'queued' } })
    },
    mexericaProjects: async (_teamId: string, raw: ProjectOperation): Promise<ProjectResponse> => {
      if (raw.kind === 'capabilities')
        return { ok: true, value: { projects: 1, area: 1, deliverables: 1 } }
      if (raw.kind === 'list') return { ok: true, value: { projects: [project] } }
      const op = raw as DeliverablesOperation

      ops.push(op)
      if (op.kind === 'deliverable') {
        if (readFailure)
          return errorResponse(readFailure.status, readFailure.code, readFailure.message)

        return { ok: true, value: { item } }
      }
      if (op.kind === 'updateDeliverable') {
        if (updateFailure)
          return errorResponse(updateFailure.status, updateFailure.code, updateFailure.message)
        item = {
          ...item,
          ...op.changes,
          revision: item.revision + 1,
          updatedAt: '2026-12-19T19:00:00.000Z',
        }

        return { ok: true, value: { item } }
      }
      if (op.kind === 'removeDeliverable') return { ok: true, value: {} }
      if (op.kind === 'deliverables') {
        return {
          ok: true,
          value: {
            items: walkthroughs.map(({ content: _content, ...summary }) => summary),
          },
        }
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
    disabled?: boolean
    onValueChange: (value: string) => void
  }) =>
    createElement(
      'select',
      {
        'aria-label': props.ariaLabel,
        value: props.value,
        disabled: props.disabled,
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
mock.module('../../../components/agent/MessageResponse', () => ({
  MessageResponse: (props: {
    children: string
    teamId: string
    className?: string
    disableRawHtml?: boolean
  }) =>
    createElement(
      'div',
      {
        'data-testid': 'deliverable-doc',
        'data-team': props.teamId,
        'data-raw-html': String(!props.disableRawHtml),
      },
      props.children,
    ),
}))
mock.module('../../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { DeliverablePage } = await import('./DeliverablePage')

function button(view: { container: Element }, label: string) {
  const match = [...view.container.querySelectorAll('button')].find(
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
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(DeliverablePage, {
        teamId: team,
        projectId,
        deliverableId,
        onOpenConversation: (sessionId: string) => conversations.push(sessionId),
      }),
    )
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
  const select = view.container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)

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
const fieldValue = (view: { container: Element }, selector: string) =>
  (view.container.querySelector(selector) as HTMLInputElement | null)?.value ?? ''

afterEach(() => {
  queryClient.clear()
  item = baseItem()
  readFailure = null
  updateFailure = null
  opened.length = 0
  messages.length = 0
  ops.length = 0
  conversations.length = 0
  external.length = 0
  copied.length = 0
  started.length = 0
  walkthroughs = []
})

test('reads the deliverable in place and opens its source conversation', async () => {
  const view = await mount()

  try {
    await settle(
      () => view.container.querySelector('h1')?.textContent === 'Plano da vitrine',
      'the item',
    )
    const doc = view.container.querySelector('[data-testid="deliverable-doc"]')

    assert.equal(doc?.getAttribute('data-team'), team)
    assert.equal(doc?.getAttribute('data-raw-html'), 'false')
    assert.match(doc?.textContent ?? '', /# Plano/)
    assert.match(view.container.textContent ?? '', /Você/)
    assert.match(view.container.textContent ?? '', /Atualizado em /)
    assert.match(view.container.textContent ?? '', /Pasta: documentos/)
    assert.match(view.container.querySelector('header p')?.textContent ?? '', /^Plano/)
    assert.ok(
      [...view.container.querySelectorAll('header span')].some(
        (entry) => entry.textContent === 'Estado',
      ),
    )
    assert.equal(
      view.container.querySelector<HTMLSelectElement>('select[aria-label="Estado"]')?.value,
      'in_progress',
    )
    await act(async () => button(view, 'Abrir conversa de origem').click())
    assert.deepEqual(conversations, ['s-1'])
    assert.equal((view.container.textContent ?? '').includes('Somente leitura'), false)
  } finally {
    await view.close()
  }
})

test('a file shows its link and a deliverable with no text says so', async () => {
  item = {
    ...item,
    kind: 'file',
    link: 'https://example.com/vendas',
    content: '',
  }
  const view = await mount()

  try {
    await settle(
      () => view.container.querySelector('h1')?.textContent === 'Plano da vitrine',
      'the item',
    )
    assert.equal(view.container.querySelector('a[href]'), null)
    assert.match(view.container.textContent ?? '', /example\.com/)
    await act(async () => button(view, 'Abrir arquivo ou página').click())
    assert.deepEqual(external, ['https://example.com/vendas'])
    assert.equal(view.container.querySelector('[data-testid="deliverable-doc"]'), null)
    assert.match(view.container.textContent ?? '', /Este entregável ainda não tem texto\./)
  } finally {
    await view.close()
  }
})

test('changes the status over the revision it was read at', async () => {
  const view = await mount()

  try {
    await settle(
      () => view.container.querySelector('h1')?.textContent === 'Plano da vitrine',
      'the item',
    )
    await choose(view, 'Estado', 'done')
    await settle(
      () =>
        view.container.querySelector<HTMLSelectElement>('select[aria-label="Estado"]')?.value ===
        'done',
      'the new status',
    )
    assert.deepEqual(ops.filter((op) => op.kind === 'updateDeliverable').at(-1), {
      kind: 'updateDeliverable',
      projectId,
      deliverableId,
      expectedRevision: 2,
      changes: { status: 'done' },
    })
  } finally {
    await view.close()
  }
})

test('edits the title and text over the revision it was read at', async () => {
  const view = await mount()

  try {
    await settle(
      () => view.container.querySelector('h1')?.textContent === 'Plano da vitrine',
      'the item',
    )
    await act(async () => button(view, 'Editar').click())
    assert.equal(view.container.querySelector('h1')?.textContent, 'Editar entregável')
    assert.equal(
      [...view.container.querySelectorAll('h1')].some(
        (entry) => entry.textContent === 'Plano da vitrine',
      ),
      false,
    )
    await type(view, 'input[aria-label="Título"]', 'Plano novo')
    await type(view, 'textarea[aria-label="Texto"]', '# Plano novo\n\nSegundo passo.')
    await act(async () => button(view, 'Salvar').click())
    await settle(() => view.container.querySelector('h1')?.textContent === 'Plano novo', 'the save')
    const update = ops.find((op) => op.kind === 'updateDeliverable')

    assert.deepEqual(update, {
      kind: 'updateDeliverable',
      projectId,
      deliverableId,
      expectedRevision: 2,
      changes: {
        kind: 'plan',
        title: 'Plano novo',
        folder: 'documentos',
        status: 'in_progress',
        content: '# Plano novo\n\nSegundo passo.',
        link: null,
      },
    })
    assert.match(
      view.container.querySelector('[data-testid="deliverable-doc"]')?.textContent ?? '',
      /Segundo passo/,
    )
    assert.equal(button(view, 'Editar').disabled, false)
  } finally {
    await view.close()
  }
})

test('a conflict shows the server phrase in Portuguese, blocks saving, and reload brings the new version', async () => {
  const view = await mount()

  try {
    await settle(
      () => view.container.querySelector('h1')?.textContent === 'Plano da vitrine',
      'the item',
    )
    await act(async () => button(view, 'Editar').click())
    await type(view, 'input[aria-label="Título"]', 'Mudança local')
    updateFailure = {
      status: 409,
      code: 'deliverable_changed',
      message: 'The deliverables changed elsewhere; refresh and retry',
    }
    await act(async () => button(view, 'Salvar').click())
    await settle(
      () =>
        (view.container.textContent ?? '').includes(
          'Outra pessoa alterou este entregável. Para continuar, carregue a versão nova; o que você escreveu aqui será perdido.',
        ),
      'the conflict alert',
    )
    assert.equal(button(view, 'Salvar').disabled, true)
    assert.ok(view.container.textContent?.includes('Carregue a versão nova para salvar.'))
    await act(async () => button(view, 'Copiar meu texto').click())
    assert.deepEqual(copied, ['# Plano\n\nPrimeiro passo.'])
    assert.deepEqual(messages, ['Copiado'])
    assert.equal(ops.filter((op) => op.kind === 'updateDeliverable').length, 1)
    assert.equal(
      (ops.find((op) => op.kind === 'updateDeliverable') as { expectedRevision: number })
        .expectedRevision,
      2,
    )

    item = { ...item, title: 'Plano da vitrine atualizado', revision: 5 }
    updateFailure = null
    await act(async () => button(view, 'Carregar versão nova').click())
    await settle(
      () => !(view.container.textContent ?? '').includes('Outra pessoa alterou este entregável'),
      'the reload',
    )
    assert.equal(fieldValue(view, 'input[aria-label="Título"]'), 'Plano da vitrine atualizado')
    assert.equal(button(view, 'Salvar').disabled, false)
    await act(async () => button(view, 'Salvar').click())
    await settle(
      () => view.container.querySelector('h1')?.textContent === 'Plano da vitrine atualizado',
      'the saved reload',
    )
    assert.equal(
      (
        ops.filter((op) => op.kind === 'updateDeliverable').at(-1) as {
          expectedRevision: number
        }
      ).expectedRevision,
      5,
    )
  } finally {
    await view.close()
  }
})

test('leaving with unsaved changes asks on the page before going', async () => {
  const view = await mount()

  try {
    await settle(
      () => view.container.querySelector('h1')?.textContent === 'Plano da vitrine',
      'the item',
    )
    await act(async () => button(view, 'Editar').click())
    await type(view, 'input[aria-label="Título"]', 'Mudança local')
    await act(async () => button(view, 'Entregáveis').click())
    await settle(
      () => (view.container.textContent ?? '').includes('Sair sem salvar?'),
      'the leave confirmation',
    )
    assert.match(
      view.container.textContent ?? '',
      /As alterações neste entregável serão perdidas\./,
    )
    assert.deepEqual(opened, [])
    await act(async () => button(view, 'Continuar editando').click())
    assert.equal((view.container.textContent ?? '').includes('Sair sem salvar?'), false)
    assert.equal(fieldValue(view, 'input[aria-label="Título"]'), 'Mudança local')
    await act(async () => button(view, 'Entregáveis').click())
    await settle(
      () => (view.container.textContent ?? '').includes('Sair sem salvar?'),
      'the leave confirmation again',
    )
    await act(async () => button(view, 'Sair sem salvar').click())
    assert.equal(opened.length, 1)
    assert.match(opened[0] ?? '', new RegExp(`/projects/${projectId}/deliverables`))
    assert.equal(opened[0]?.includes(deliverableId), false)
  } finally {
    await view.close()
  }
})

test('deleting asks on the page and sends the revision it was read at', async () => {
  const view = await mount()

  try {
    await settle(
      () => view.container.querySelector('h1')?.textContent === 'Plano da vitrine',
      'the item',
    )
    await act(async () => button(view, 'Apagar').click())
    await settle(
      () => (view.container.textContent ?? '').includes('Apagar este entregável?'),
      'the delete confirmation',
    )
    assert.equal(dom.document.body.querySelector('[role="dialog"]'), null)
    assert.match(
      view.container.textContent ?? '',
      /“Plano da vitrine” será apagado para todas as pessoas que veem este projeto\. Não dá para desfazer\./,
    )
    const confirmation = view.container.querySelector('[role="alertdialog"]')

    assert.ok(confirmation)
    assert.equal(dom.document.activeElement, confirmation)
    assert.equal(button(view, 'Editar').disabled, true)
    assert.equal(button(view, 'Abrir conversa de origem').disabled, true)
    assert.equal(
      view.container.querySelector<HTMLSelectElement>('select[aria-label="Estado"]')?.disabled,
      true,
    )
    assert.equal(
      ops.some((op) => op.kind === 'removeDeliverable'),
      false,
    )
    await act(async () => button(view, 'Cancelar').click())
    assert.equal((view.container.textContent ?? '').includes('Apagar este entregável?'), false)
    await act(async () => button(view, 'Apagar').click())
    await settle(
      () => (view.container.textContent ?? '').includes('Apagar este entregável?'),
      'the delete confirmation again',
    )
    await act(async () => button(view, 'Apagar entregável').click())
    await settle(() => opened.length === 1, 'the list after deleting')
    assert.deepEqual(
      ops.find((op) => op.kind === 'removeDeliverable'),
      {
        kind: 'removeDeliverable',
        projectId,
        deliverableId,
        expectedRevision: 2,
      },
    )
    assert.match(opened[0] ?? '', new RegExp(`/projects/${projectId}/deliverables$`))
  } finally {
    await view.close()
  }
})

test('a read-only deliverable has no edit, delete or status controls', async () => {
  item = { ...item, canManage: false, status: 'done', source: { by: 'bot', userId: 'bot-1' } }
  const view = await mount()

  try {
    await settle(
      () => view.container.querySelector('h1')?.textContent === 'Plano da vitrine',
      'the item',
    )
    assert.match(view.container.textContent ?? '', /Somente leitura/)
    assert.match(view.container.textContent ?? '', /Agente/)
    assert.match(view.container.textContent ?? '', /Pronto/)
    assert.equal(view.container.querySelectorAll('select').length, 0)
    assert.equal(
      [...view.container.querySelectorAll('button')].some((entry) =>
        ['Editar', 'Apagar'].includes(entry.textContent?.trim() ?? ''),
      ),
      false,
    )
  } finally {
    await view.close()
  }
})

test('a missing deliverable says so and offers the way back', async () => {
  readFailure = { status: 404, code: 'deliverable_not_found', message: 'Deliverable not found' }
  const view = await mount()

  try {
    await settle(
      () =>
        (view.container.textContent ?? '').includes(
          'Este entregável não está disponível. Pode ter sido apagado ou você não tem acesso.',
        ),
      'the missing message',
    )
    await act(async () => button(view, 'Voltar aos entregáveis').click())
    assert.match(opened[0] ?? '', new RegExp(`/projects/${projectId}/deliverables$`))
  } finally {
    await view.close()
  }
})

test('the form blocks an invalid folder before calling the server', async () => {
  const view = await mount()

  try {
    await settle(
      () => view.container.querySelector('h1')?.textContent === 'Plano da vitrine',
      'the item',
    )
    await act(async () => button(view, 'Editar').click())
    await type(view, 'input[aria-label="Pasta"]', 'a/b/c/d')
    await act(async () => button(view, 'Salvar').click())
    assert.deepEqual(messages, ['Use até três níveis de pasta, sem barras no começo ou no fim.'])
    assert.equal(
      ops.some((op) => op.kind === 'updateDeliverable'),
      false,
    )
  } finally {
    await view.close()
  }
})

test('a link that is not a web address never shows a way to open it', async () => {
  item = { ...item, kind: 'file', link: ['java', 'script:alert(1)'].join('') }
  const view = await mount()

  try {
    await settle(
      () => view.container.querySelector('h1')?.textContent === 'Plano da vitrine',
      'the item',
    )
    assert.equal(
      [...view.container.querySelectorAll('button')].some(
        (entry) => entry.textContent?.trim() === 'Abrir arquivo ou página',
      ),
      false,
    )
    assert.deepEqual(external, [])
  } finally {
    await view.close()
  }
})

test('the header asks the Bot for the delivery summary when the conversation has no guide yet', async () => {
  const view = await mount()

  try {
    await settle(
      () => button(view, 'Pedir guia do que mudou') !== undefined,
      'the summary action in the header',
    )
    await act(async () => button(view, 'Pedir guia do que mudou').click())
    await settle(() => started.length === 1, 'the request to the Agent')
    assert.equal(started[0]?.sessionId, 's-1')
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

test('the header opens the newest guide of the conversation when there is one', async () => {
  walkthroughs = [
    {
      ...item,
      id: '10000000-0000-4000-8000-000000000011',
      kind: 'walkthrough',
      title: 'Guia antigo',
      source: { by: 'bot', userId: owner, sessionId: 's-1' },
      createdAt: '2026-12-17T12:00:00.000Z',
    },
    {
      ...item,
      id: '10000000-0000-4000-8000-000000000012',
      kind: 'walkthrough',
      title: 'Guia novo',
      source: { by: 'bot', userId: owner, sessionId: 's-1' },
      createdAt: '2026-12-19T12:00:00.000Z',
    },
  ]
  const view = await mount()

  try {
    await settle(
      () => button(view, 'Ver guia do que mudou') !== undefined,
      'the summary action in the header',
    )
    await act(async () => button(view, 'Ver guia do que mudou').click())
    assert.match(
      opened[0] ?? '',
      new RegExp(`/projects/${projectId}/deliverables/10000000-0000-4000-8000-000000000012$`),
    )
    assert.equal(started.length, 0)
  } finally {
    await view.close()
  }
})

test('the first heading is not shown again when it repeats the title', async () => {
  item = { ...item, content: '# Plano da vitrine\n\nPrimeiro passo.' }
  const view = await mount()

  try {
    await settle(
      () => view.container.querySelector('h1')?.textContent === 'Plano da vitrine',
      'the item',
    )
    const doc = view.container.querySelector('[data-testid="deliverable-doc"]')?.textContent ?? ''

    assert.equal(doc.includes('# Plano da vitrine'), false)
    assert.match(doc, /Primeiro passo\./)
  } finally {
    await view.close()
  }
})
