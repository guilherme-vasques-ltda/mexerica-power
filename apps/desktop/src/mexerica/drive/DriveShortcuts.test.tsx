import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { Location } from './library'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  localStorage: dom.localStorage,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'pt-BR')
notifyManager.setScheduler(queueMicrotask)

const project = { id: '00000000-0000-4000-8000-000000000001', name: 'Loja Aurora' }
const at = '2026-12-19T18:00:00.000Z'
const target = (id: string, title: string, folder: string) => ({
  id: `s-${id}`,
  available: true,
  project,
  item: {
    id: `10000000-0000-4000-8000-00000000000${id}`,
    projectId: project.id,
    folder,
    kind: 'plan',
    title,
    status: 'todo',
    link: null,
    source: { by: 'person', userId: 'ana' },
    revision: 3,
    createdAt: at,
    updatedAt: at,
    canManage: true,
  },
})
const ops: { team: string; kind: string; shortcutId?: string }[] = []
const opened: string[] = []
const messages: string[] = []
let rows: object[] = []
let status = 200
let shortcuts = 1

Object.assign(dom, {
  api: {
    mexericaProjects: async (team: string, op: { kind: string; shortcutId?: string }) => {
      if (op.kind === 'capabilities')
        return {
          ok: true,
          value: { projects: 1, deliverables: 1, deliverableShortcuts: shortcuts },
        }
      ops.push({ team, ...op })
      if (status !== 200) return { ok: false, status, message: 'unavailable' }
      if (op.kind === 'removeDeliverableShortcut')
        rows = rows.filter((row) => (row as { id: string }).id !== op.shortcutId)

      return { ok: true, value: { items: team === 'loja' ? rows : [] } }
    },
  },
})
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'ana' }) }))
mock.module('../../components/ui/toast', () => ({
  toast: {
    success: (text: string) => messages.push(text),
    error: (text: string) => messages.push(text),
    apiError: (text: string) => messages.push(text),
  },
}))
mock.module('../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { DriveShortcuts } = await import('./DriveShortcuts')

const home: Location = {
  target: { scope: 'personal' },
  folder: '',
  search: '',
  category: 'active',
}
const container = dom.document.createElement('div')

dom.document.body.append(container)
let root = createRoot(container as unknown as HTMLElement)
const text = () => container.textContent ?? ''
const show = (teamId = 'loja', location: Partial<Location> = {}) =>
  act(async () =>
    root.render(<DriveShortcuts teamId={teamId} location={{ ...home, ...location }} />),
  )

async function settle(check: () => boolean, what: string) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (check()) return
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  }
  throw new Error(`Timed out waiting for ${what}: ${text()}`)
}

afterEach(async () => {
  await act(async () => root.unmount())
  root = createRoot(container as unknown as HTMLElement)
  queryClient.clear()
  rows = []
  status = 200
  shortcuts = 1
  for (const list of [ops, opened, messages]) list.length = 0
})

test('a shortcut shows what the original is now and opens it', async () => {
  rows = [target('1', 'Tabela de frete', 'Preços'), { id: 's-9', available: false }]
  await show()
  await settle(() => text().includes('Tabela de frete'), 'the shortcut')
  assert.match(text(), /Loja Aurora \/ Preços · Plano · v3/)
  assert.match(text(), /Original indisponível/)
  const open = [...container.querySelectorAll('button')].find((button) =>
    button.textContent?.includes('Tabela de frete'),
  )

  await act(async () => open?.click())
  assert.match(
    opened[0] ?? '',
    /projects\/00000000-0000-4000-8000-000000000001\/deliverables\/10000000-0000-4000-8000-000000000001$/u,
  )
  // An unavailable one can only be removed.
  const remove = container.querySelector<HTMLButtonElement>('button[aria-label="Remover atalho"]')

  await act(async () => remove?.click())
  await settle(() => !text().includes('Original indisponível'), 'the removal')
  assert.ok(ops.some((op) => op.kind === 'removeDeliverableShortcut' && op.shortcutId === 's-9'))
  assert.deepEqual(messages, ['Atalho removido. O original continua no projeto.'])
})

test('the Drive search reaches the title and folder, and an unavailable one never matches', async () => {
  rows = [
    target('1', 'Tabela de frete', 'Preços'),
    target('2', 'Plano de campanha', 'Agência'),
    { id: 's-9', available: false },
  ]
  await show('loja', { search: 'precos' })
  await settle(() => text().includes('Tabela de frete'), 'the match')
  assert.doesNotMatch(text(), /Plano de campanha|indisponível/)
})

test('lost access and a failed check take the title off the open screen', async () => {
  rows = [target('1', 'Tabela de frete', 'Preços')]
  await show()
  await settle(() => text().includes('Tabela de frete'), 'the shortcut')
  rows = [{ id: 's-1', available: false }]
  await act(async () => queryClient.invalidateQueries())
  await settle(() => text().includes('Original indisponível'), 'the lost access')
  assert.doesNotMatch(text(), /Tabela de frete|Loja Aurora|Preços/)

  rows = [target('1', 'Tabela de frete', 'Preços')]
  await act(async () => queryClient.invalidateQueries())
  await settle(() => text().includes('Tabela de frete'), 'the access back')
  status = 403
  await act(async () => queryClient.invalidateQueries())
  await settle(() => text().includes('Não foi possível carregar os seus atalhos.'), 'the failure')
  assert.doesNotMatch(text(), /Tabela de frete/)
})

test('another team, folder or place shows none, and an older server never asks', async () => {
  rows = [target('1', 'Tabela de frete', 'Preços')]
  await show()
  await settle(() => text().includes('Tabela de frete'), 'the shortcut')
  await show('agencia')
  await settle(() => ops.some((op) => op.team === 'agencia'), 'the other team')
  assert.equal(text(), '')
  for (const place of [
    { folder: 'Documentos' },
    { target: { scope: 'team' as const } },
    { category: 'trash' as const },
  ]) {
    await show('loja', place)
    assert.equal(text(), '')
  }

  queryClient.clear()
  shortcuts = 0
  ops.length = 0
  await show()
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
  assert.equal(text(), '')
  assert.deepEqual(ops, [])
})
