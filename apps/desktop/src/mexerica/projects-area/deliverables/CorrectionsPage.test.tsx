import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DeliverablesOperation } from './contract'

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

const projectId = '00000000-0000-4000-8000-000000000001'
const deliverableId = '10000000-0000-4000-8000-000000000001'
const at = '2026-12-19T18:00:00.000Z'
const by = { by: 'person', userId: 'ana' }
const correction = {
  id: '50000000-0000-4000-8000-000000000001',
  text: 'O prazo do Sul está errado.',
  status: 'open',
  openedRevision: 1,
  candidate: { revision: 2 },
  confirmation: null,
  history: [{ action: 'opened', revision: 1, by, at }],
  sequence: 4,
}
const version = (revision: number) => ({
  revision,
  kind: 'plan',
  title: `Frete v${String(revision)}`,
  folder: '',
  status: 'todo',
  link,
  author: by,
  createdAt: at,
  content: `Texto da versão ${String(revision)}`,
})
const ops: DeliverablesOperation[] = []
const messages: string[] = []
let revision = 3
let canConfirm = true
let enabled = 1
let refused = ''
let down = 0
let link: string | null = null

const answer = (op: { kind: string; revision?: number }) => {
  switch (op.kind) {
    case 'capabilities':
      return { projects: 1, deliverables: 1, deliverableCorrections: enabled }
    case 'list':
      return { projects: [] }
    case 'deliverable':
      return {
        item: {
          ...version(revision),
          id: deliverableId,
          projectId,
          source: by,
          updatedAt: at,
          canManage: canConfirm,
        },
      }
    case 'deliverableVersions':
      return { items: [3, 2, 1].map(version) }
    case 'deliverableVersion':
      return { item: version(op.revision ?? 0) }
    case 'corrections':
      return { items: [correction], canReport: true, canConfirm }
    default:
      return {}
  }
}

Object.assign(dom, {
  api: {
    mexericaProjects: async (_team: string, op: DeliverablesOperation) => {
      ops.push(op)
      if (down && op.kind === 'corrections') return { ok: false, status: down, message: 'x' }
      if (refused && op.kind === 'confirmCorrection')
        return {
          ok: false,
          status: 409,
          message: `__ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code: refused })}`,
        }

      return { ok: true, value: answer(op) }
    },
  },
})
mock.module('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'ana' }) }))
mock.module('../../../lib/bindingAccess', () => ({
  useTeamMembers: () => [],
  memberDisplayName: () => '',
}))
mock.module('../../../components/ui/toast', () => ({
  toast: {
    success: (text: string) => messages.push(text),
    error: (text: string) => messages.push(text),
    apiError: (text: string) => messages.push(text),
  },
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { CorrectionsPage } = await import('./CorrectionsPage')
let unmount = () => {}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)))

async function show() {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  unmount = () => {
    act(() => root.unmount())
    host.remove()
  }
  act(() =>
    root.render(
      <CorrectionsPage teamId="loja" projectId={projectId} deliverableId={deliverableId} />,
    ),
  )
  await settle()
  await settle()

  return host
}

const button = (host: HTMLElement, name: string) =>
  [...host.querySelectorAll('button')].find((node) => node.textContent?.trim() === name)

async function press(host: HTMLElement, name: string) {
  const node = button(host, name)

  assert.ok(node, name)
  act(() => node.click())
  await settle()
}

afterEach(() => {
  unmount()
  queryClient.clear()
  ops.length = 0
  messages.length = 0
  revision = 3
  canConfirm = true
  enabled = 1
  refused = ''
  down = 0
  link = null
})

test('confirms the version on screen, even when a newer one was saved meanwhile', async () => {
  const host = await show()

  assert.match(host.textContent ?? '', /Texto da versão 3/u)
  await press(host, 'A versão 2 pode ter corrigido isto')
  assert.match(host.textContent ?? '', /Texto da versão 2/u)
  revision = 4
  await act(() => queryClient.refetchQueries())
  await settle()
  assert.match(host.textContent ?? '', /Texto da versão 2/u)
  await press(host, 'Confirmar na versão 2')
  assert.deepEqual(
    ops.find((op) => op.kind === 'confirmCorrection'),
    {
      kind: 'confirmCorrection',
      projectId,
      deliverableId,
      correctionId: correction.id,
      revision: 2,
      expectedSequence: 4,
    },
  )
})

test('a decision made elsewhere is told, and the list is read again', async () => {
  refused = 'correction_changed'
  const host = await show()
  const before = ops.filter((op) => op.kind === 'corrections').length

  await press(host, 'Confirmar na versão 3')
  assert.deepEqual(messages, ['Esta correção mudou em outro lugar. Confira de novo.'])
  assert.ok(ops.filter((op) => op.kind === 'corrections').length > before)
})

test('who cannot change the deliverable suggests, and does not confirm', async () => {
  canConfirm = false
  const host = await show()

  assert.equal(button(host, 'Confirmar na versão 3'), undefined)
  await press(host, 'Sugerir a versão 3')
  assert.equal(ops.filter((op) => op.kind === 'suggestCorrection').length, 1)
})

test('an older server is never asked for corrections', async () => {
  enabled = 0
  const host = await show()

  assert.equal(
    ops.some((op) => op.kind === 'corrections'),
    false,
  )
  assert.doesNotMatch(host.textContent ?? '', /O prazo do Sul/u)
})

test('a passing failure keeps the text being written and the version being read', async () => {
  const host = await show()

  await press(host, 'A versão 2 pode ter corrigido isto')
  const field = host.querySelector('textarea')

  down = 500
  await act(() => queryClient.refetchQueries())
  await settle()
  assert.ok(field)
  assert.equal(host.querySelector('textarea') === field, true)
  assert.match(host.textContent ?? '', /Texto da versão 2/u)
  assert.match(host.textContent ?? '', /Não foi possível carregar as correções/u)
  down = 404
  await act(() => queryClient.refetchQueries())
  await settle()
  assert.equal(host.querySelector('textarea') === null, true)
  assert.doesNotMatch(host.textContent ?? '', /O prazo do Sul|Texto da versão/u)
})

test('a link is shown before it can be confirmed', async () => {
  link = 'https://loja.example/vitrine'
  const host = await show()

  assert.ok(button(host, link))
  assert.ok(button(host, 'Confirmar na versão 3'))
})
