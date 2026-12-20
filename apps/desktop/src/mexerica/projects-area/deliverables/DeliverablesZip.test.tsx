import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { strFromU8, unzipSync } from 'fflate'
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
const ops: DeliverablesOperation[] = []
const saves: { defaultPath: string; bytes: Uint8Array }[] = []
const toasts: { kind: string; title: string; description?: string }[] = []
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
const at = '2026-12-19T18:00:00.000Z'
let items: Deliverable[] = []
let readFailureId: string | null = null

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
    content: '# Plano\n\nVitrine nova.',
  }),
  item('10000000-0000-4000-8000-000000000002', {
    title: 'Especificação da API',
    kind: 'spec',
    status: 'done',
    folder: 'documentos',
    source: { by: 'person', userId: bia },
    content: '# Especificação\n\nPedidos.',
  }),
  item('10000000-0000-4000-8000-000000000003', {
    title: 'Página de vendas',
    kind: 'file',
    status: 'todo',
    folder: 'documentos',
    link: 'https://example.com/vendas',
    source: { by: 'bot', userId: 'bot-1', sessionId: 's2' },
    content: '',
  }),
  item('10000000-0000-4000-8000-000000000004', {
    title: 'Revisão de dezembro',
    kind: 'review',
    status: 'done',
    folder: 'revisoes',
    source: { by: 'bot', userId: 'bot-1', sessionId: 's3' },
    content: '# Revisão\n\nTudo certo.',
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

Object.assign(dom, {
  api: {
    mexericaProjects: async (_teamId: string, raw: ProjectOperation): Promise<ProjectResponse> => {
      if (raw.kind === 'capabilities')
        return { ok: true, value: { projects: 1, area: 1, deliverables: 1 } }
      if (raw.kind === 'list') return { ok: true, value: { projects: [project] } }
      const op = raw as DeliverablesOperation

      ops.push(op)
      if (op.kind === 'deliverables') return { ok: true, value: { items: filterItems(op) } }
      if (op.kind === 'deliverable') {
        if (readFailureId === op.deliverableId) return errorResponse(403, 'forbidden', 'Forbidden')

        const found = items.find((entry) => entry.id === op.deliverableId)

        return found
          ? { ok: true, value: { item: found } }
          : errorResponse(404, 'deliverable_not_found', 'Not found')
      }

      return { ok: true, value: {} }
    },
    mexericaSaveDeliverablesZip: async (defaultPath: string, bytes: Uint8Array) => {
      saves.push({ defaultPath, bytes })

      return { saved: true, path: `/tmp/${defaultPath}` }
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
    success: (title: string, description?: string) =>
      toasts.push({ kind: 'success', title, ...(description ? { description } : {}) }),
    error: (title: string, description?: string) =>
      toasts.push({ kind: 'error', title, ...(description ? { description } : {}) }),
    apiError: (title: string) => toasts.push({ kind: 'error', title }),
  },
}))
mock.module('../../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { DeliverablesPage } = await import('./DeliverablesPage')
const { clearGroupDeliverablesFilter, openGroupDeliverables } = await import('./navigation')

function button(view: { container: Element }, label: string) {
  const match = [...view.container.querySelectorAll('button')].find(
    (entry) => entry.textContent?.trim() === label,
  )

  assert.ok(match, `Missing ${label} in ${view.container.textContent}`)

  return match as HTMLButtonElement
}
async function settle(check: () => boolean, what: string) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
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
  const select = view.container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)

  assert.ok(select, `Missing select ${label}`)
  await act(async () => {
    select.value = value
    select.dispatchEvent(new dom.Event('change', { bubbles: true }) as never)
  })
}
async function pick(view: { container: Element }, title: string) {
  const box = view.container.querySelector<HTMLElement>(
    `[role="checkbox"][aria-label="Selecionar ${title}"]`,
  )

  assert.ok(box, `Missing checkbox for ${title}`)
  await act(async () => box.click())
}

afterEach(() => {
  queryClient.clear()
  items = []
  readFailureId = null
  opened.length = 0
  toasts.length = 0
  saves.length = 0
  ops.length = 0
  clearGroupDeliverablesFilter()
})

test('the bar shows the selection, downloads only the selected items and saves the ZIP', async () => {
  items = seed()
  const view = await mount()

  try {
    await settle(() => (view.container.textContent ?? '').includes('Plano da vitrine'), 'the list')
    assert.equal(button(view, 'Baixar selecionados (.zip)').disabled, true)
    assert.equal(button(view, 'Baixar tudo (.zip)').disabled, false)

    await pick(view, 'Plano da vitrine')
    assert.ok(view.container.textContent?.includes('1 selecionado'))
    assert.equal(view.container.textContent?.includes('1 selecionados'), false)
    await pick(view, 'Página de vendas')
    await pick(view, 'Revisão de dezembro')
    assert.ok(view.container.textContent?.includes('3 selecionados'))
    assert.equal(button(view, 'Baixar selecionados (.zip)').disabled, false)
    const boxes = [...view.container.querySelectorAll('[role="checkbox"]')].filter(
      (box) => !box.getAttribute('aria-label')?.startsWith('Selecionar pasta'),
    )

    assert.equal(boxes.filter((box) => box.getAttribute('aria-checked') === 'true').length, 3)

    await act(async () => button(view, 'Baixar selecionados (.zip)').click())
    await settle(() => saves.length === 1, 'the ZIP save')
    const read = ops.filter(
      (op): op is Extract<DeliverablesOperation, { kind: 'deliverable' }> =>
        op.kind === 'deliverable',
    )

    assert.deepEqual(read.map((op) => op.deliverableId).sort(), [
      '10000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000003',
      '10000000-0000-4000-8000-000000000004',
    ])
    assert.equal(saves[0]?.defaultPath, 'Loja.zip')
    const zip = unzipSync(saves[0]!.bytes)

    assert.deepEqual(Object.keys(zip).sort(), [
      'documentos/Plano da vitrine.md',
      'documentos/Página de vendas.md',
      'revisoes/Revisão de dezembro.md',
    ])
    assert.equal(
      strFromU8(zip['documentos/Página de vendas.md']!),
      '[Página de vendas](https://example.com/vendas)\n',
    )
    assert.equal(strFromU8(zip['documentos/Plano da vitrine.md']!), '# Plano\n\nVitrine nova.')
    assert.equal(strFromU8(zip['revisoes/Revisão de dezembro.md']!), '# Revisão\n\nTudo certo.')
    assert.deepEqual(toasts, [{ kind: 'success', title: 'ZIP salvo', description: '3 arquivo(s)' }])
  } finally {
    await view.close()
  }
})

test('download all follows the current type filter and leaves the rest out', async () => {
  items = seed()
  const view = await mount()

  try {
    await settle(() => (view.container.textContent ?? '').includes('Plano da vitrine'), 'the list')
    await choose(view, 'Tipo', 'plan')
    await settle(
      () => (view.container.textContent ?? '').includes('Especificação da API') === false,
      'the filtered list',
    )
    await act(async () => button(view, 'Baixar tudo (.zip)').click())
    await settle(() => saves.length === 1, 'the ZIP save')
    const read = ops.filter(
      (op): op is Extract<DeliverablesOperation, { kind: 'deliverable' }> =>
        op.kind === 'deliverable',
    )

    assert.deepEqual(
      read.map((op) => op.deliverableId),
      ['10000000-0000-4000-8000-000000000001'],
    )
    assert.deepEqual(Object.keys(unzipSync(saves[0]!.bytes)), ['documentos/Plano da vitrine.md'])
    assert.deepEqual(ops.filter((op) => op.kind === 'deliverables').at(-1), {
      kind: 'deliverables',
      projectId,
      filter: { kind: 'plan' },
    })
  } finally {
    await view.close()
  }
})

test('download all from a group link stays inside the group list', async () => {
  items = seed()
  openGroupDeliverables(team, projectId, ['s1', 's2'], 'Front end')
  opened.length = 0
  const view = await mount()

  try {
    await settle(
      () => (view.container.textContent ?? '').includes('Mostrando entregáveis de Front end'),
      'the group filter',
    )
    await act(async () => button(view, 'Baixar tudo (.zip)').click())
    await settle(() => saves.length === 1, 'the ZIP save')
    const read = ops.filter(
      (op): op is Extract<DeliverablesOperation, { kind: 'deliverable' }> =>
        op.kind === 'deliverable',
    )

    assert.deepEqual(read.map((op) => op.deliverableId).sort(), [
      '10000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000003',
    ])
    assert.deepEqual(Object.keys(unzipSync(saves[0]!.bytes)).sort(), [
      'documentos/Plano da vitrine.md',
      'documentos/Página de vendas.md',
    ])
  } finally {
    await view.close()
  }
})

test('a failed read names the item and creates no ZIP', async () => {
  items = seed()
  readFailureId = '10000000-0000-4000-8000-000000000003'
  const view = await mount()

  try {
    await settle(() => (view.container.textContent ?? '').includes('Plano da vitrine'), 'the list')
    await pick(view, 'Plano da vitrine')
    await pick(view, 'Página de vendas')
    await act(async () => button(view, 'Baixar selecionados (.zip)').click())
    await settle(() => toasts.length === 1, 'the error toast')
    assert.equal(saves.length, 0)
    assert.equal(toasts[0]?.kind, 'error')
    assert.ok(toasts[0]?.title.includes('ZIP'))
    assert.ok(toasts[0]?.description?.includes('Página de vendas'))
  } finally {
    await view.close()
  }
})

test('an empty list keeps both ZIP buttons disabled', async () => {
  items = seed()
  const view = await mount()

  try {
    await settle(() => (view.container.textContent ?? '').includes('Plano da vitrine'), 'the list')
    await choose(view, 'Tipo', 'task')
    await settle(
      () => view.container.textContent?.includes('Nenhum entregável com esse filtro.'),
      'the empty filtered list',
    )
    assert.equal(button(view, 'Baixar selecionados (.zip)').disabled, true)
    assert.equal(button(view, 'Baixar tudo (.zip)').disabled, true)
    assert.equal(saves.length, 0)
    assert.equal(
      ops.filter((op) => op.kind === 'deliverable' && op.deliverableId.startsWith('10000000'))
        .length,
      0,
    )
  } finally {
    await view.close()
  }
})

test('more than 200 deliverables explains the limit and creates no ZIP', async () => {
  items = Array.from({ length: 201 }, (_, index) =>
    item(`10000000-0000-4000-8000-${String(index + 100000000).padStart(12, '0')}`, {
      title: `Entregável ${String(index + 1)}`,
      kind: 'plan',
      status: 'todo',
      folder: 'documentos',
    }),
  )
  const view = await mount()

  try {
    await settle(() => (view.container.textContent ?? '').includes('Entregável 1'), 'the list')
    await act(async () => button(view, 'Baixar tudo (.zip)').click())
    await settle(() => toasts.length === 1, 'the limit toast')
    assert.equal(saves.length, 0)
    assert.equal(toasts[0]?.kind, 'error')
    assert.equal(
      toasts[0]?.description,
      'Esta lista tem 201 entregáveis e o ZIP aceita até 200. Filtre ou selecione menos.',
    )
    assert.equal(
      ops.some((op) => op.kind === 'deliverable'),
      false,
    )
  } finally {
    await view.close()
  }
})

test('the folder box marks and clears its folder, and Clear selection empties it', async () => {
  items = seed()
  const view = await mount()
  const folderBox = () =>
    view.container.querySelector<HTMLElement>(
      '[role="checkbox"][aria-label="Selecionar pasta documentos"]',
    )

  try {
    await settle(() => (view.container.textContent ?? '').includes('Plano da vitrine'), 'the list')
    assert.equal(folderBox()?.getAttribute('aria-checked'), 'false')

    await pick(view, 'Plano da vitrine')
    assert.equal(folderBox()?.getAttribute('aria-checked'), 'mixed')

    await act(async () => folderBox()?.click())
    assert.equal(folderBox()?.getAttribute('aria-checked'), 'true')
    assert.ok(view.container.textContent?.includes('3 selecionados'))

    await act(async () => folderBox()?.click())
    assert.equal(folderBox()?.getAttribute('aria-checked'), 'false')
    assert.equal(button(view, 'Baixar selecionados (.zip)').disabled, true)

    await act(async () => folderBox()?.click())
    await pick(view, 'Revisão de dezembro')
    assert.ok(view.container.textContent?.includes('4 selecionados'))
    await act(async () => button(view, 'Limpar seleção').click())
    assert.equal(view.container.textContent?.includes('4 selecionados'), false)
    assert.equal(
      view.container.querySelectorAll('[role="checkbox"][aria-checked="true"]').length,
      0,
    )
  } finally {
    await view.close()
  }
})

test('more than 50 MB says how much the selection holds and creates no ZIP', async () => {
  items = seed()
  items[0] = { ...items[0]!, content: 'a'.repeat(51 * 1024 * 1024) }
  const view = await mount()

  try {
    await settle(() => (view.container.textContent ?? '').includes('Plano da vitrine'), 'the list')
    await pick(view, 'Plano da vitrine')
    await pick(view, 'Revisão de dezembro')
    await act(async () => button(view, 'Baixar selecionados (.zip)').click())
    await settle(() => toasts.length === 1, 'the limit toast')
    assert.equal(saves.length, 0)
    assert.deepEqual(toasts[0], {
      kind: 'error',
      title: 'Não foi possível montar o ZIP',
      description: 'A seleção soma 52 MB e o ZIP aceita até 50 MB. Selecione menos.',
    })
  } finally {
    await view.close()
  }
})
