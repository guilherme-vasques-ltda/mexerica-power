import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Deliverable, DeliverablesOperation } from './contract'
import type { ProjectOperation, ProjectResponse } from '../../projects/contract'
import type { ReactNode } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = { window: dom, navigator: dom.navigator }

browser.IS_REACT_ACT_ENVIRONMENT = true

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'pt-BR')
notifyManager.setScheduler(queueMicrotask)

const team = 'team-a'
const projectId = '00000000-0000-4000-8000-000000000001'
const deliverableId = '10000000-0000-4000-8000-000000000001'
const at = '2026-12-19T18:00:00.000Z'
const ops: DeliverablesOperation[] = []
const messages: string[] = []
const note = (text: string) => messages.push(text)
const conversations: string[] = []
let history = true
let canManage = true

const item = (): Deliverable => ({
  id: deliverableId,
  projectId,
  folder: '',
  kind: 'plan',
  title: 'Plano novo',
  status: 'todo',
  link: null,
  source: { by: 'person', userId: 'owner' },
  revision: 3,
  createdAt: at,
  updatedAt: at,
  canManage,
  content: 'um\ndois novo\ntrês',
})
const version = (revision: number, by: 'person' | 'bot' = revision === 2 ? 'bot' : 'person') => ({
  revision,
  kind: 'plan',
  title: revision === 3 ? 'Plano novo' : 'Plano',
  folder: '',
  status: 'todo',
  link: null,
  author:
    by === 'bot' ? { by, userId: 'owner', botId: 's-9', sessionId: 's-9' } : { by, userId: 'bia' },
  createdAt: at,
})
const trashed = () => ({
  ...item(),
  title: 'Rascunho apagado',
  content: undefined,
  deletedAt: at,
  deletedBy: 'bia',
  purgeAfter: '2027-01-18T18:00:00.000Z',
})

Object.assign(dom, {
  api: {
    mexericaProjects: async (_teamId: string, raw: ProjectOperation): Promise<ProjectResponse> => {
      if (raw.kind === 'capabilities')
        return {
          ok: true,
          value: { projects: 1, deliverables: 1, ...(history ? { deliverableHistory: 1 } : {}) },
        }
      const op = raw as DeliverablesOperation

      ops.push(op)
      switch (op.kind) {
        case 'deliverableVersions':
          return { ok: true, value: { items: [3, 2, 1].map((n) => version(n)) } }
        case 'deliverableVersion':
          return {
            ok: true,
            value: { item: { ...version(op.revision, 'bot'), content: 'um\ndois\ntrês' } },
          }
        case 'restoreDeliverableVersion':
          return { ok: true, value: { item: { ...item(), revision: 4, title: 'Plano' } } }
        case 'deliverableTrash':
          return { ok: true, value: { items: [trashed()] } }
        case 'restoreTrashedDeliverable':
          return { ok: true, value: { item: { ...item(), title: 'Rascunho apagado' } } }
        default:
          return { ok: true, value: {} }
      }
    },
  },
})

mock.module('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('../../../lib/bindingAccess', () => ({
  useTeamMembers: () => [{ id: 'bia', name: 'Bia', username: 'bia', email: '', removedAt: null }],
  memberDisplayName: (member: { name: string }) => member.name,
}))
mock.module('../../../components/ui/toast', () => ({
  toast: { success: note, error: note, apiError: note },
}))
mock.module('./DeliverySummary', () => ({ DeliverableSummaryAction: () => null }))
mock.module('../../../components/Modal', () => ({
  Modal: (props: { open: boolean; title: string; children: ReactNode }) =>
    props.open
      ? createElement('div', { role: 'dialog', 'aria-label': props.title }, props.children)
      : null,
}))
mock.module('../../../components/ConfirmDialog', () => ({
  ConfirmDialog: (props: {
    open: boolean
    title: string
    description: string
    confirmLabel: string
    onConfirm: () => void
  }) =>
    props.open
      ? createElement(
          'div',
          { role: 'alertdialog' },
          createElement('p', null, props.title),
          createElement('p', null, props.description),
          createElement('button', { onClick: props.onConfirm }, `ok:${props.confirmLabel}`),
        )
      : null,
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { DeliverableActions } = await import('./DeliverableHistory')
const { DeliverableTrashButton } = await import('./DeliverableTrash')

const text = (view: { container: Element }) => view.container.textContent ?? ''
const find = (view: { container: Element }, label: string) =>
  [...view.container.querySelectorAll('button')].find(
    (entry) => entry.textContent?.trim() === label,
  )

function button(view: { container: Element }, label: string) {
  const match = find(view, label)

  assert.ok(match, `Missing ${label} in ${text(view)}`)

  return match
}
async function settle(check: () => boolean, what: string) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (check()) return
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  }
  throw new Error(`Timed out waiting for ${what}`)
}
async function mount(node: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(node))

  return {
    container,
    close: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}
const actions = () =>
  createElement(DeliverableActions, {
    teamId: team,
    item: item(),
    onOpenConversation: (id: string) => conversations.push(id),
  })

afterEach(() => {
  queryClient.clear()
  history = true
  canManage = true
  ops.length = 0
  messages.length = 0
  conversations.length = 0
})

test('the history lists who saved each version, compares one with the current text and restores it on top', async () => {
  const view = await mount(actions())

  try {
    await settle(() => Boolean(find(view, 'Histórico de versões')), 'the history button')
    await act(async () => button(view, 'Histórico de versões').click())
    await settle(() => text(view).includes('O que mudou da versão 2'), 'the comparison')
    for (const seen of [/Versão atual · v3/, /Bia/, /Bot/, /- dois/, /\+ dois novo/, /- Plano/])
      assert.match(text(view), seen)
    await act(async () => button(view, 'Abrir conversa').click())
    assert.deepEqual(conversations, ['s-9'])
    await act(async () => button(view, 'Restaurar versão').click())
    assert.match(text(view), /Restaurar a versão 2\?/)
    await act(async () => button(view, 'ok:Restaurar').click())
    await settle(() => messages.includes('Versão 2 restaurada'), 'the restore')
    assert.deepEqual(
      ops.find((op) => op.kind === 'restoreDeliverableVersion'),
      {
        kind: 'restoreDeliverableVersion',
        projectId,
        deliverableId,
        revision: 2,
        expectedRevision: 3,
      },
    )
  } finally {
    await view.close()
  }
})

test('someone who cannot change it compares but never restores; an older server shows no history', async () => {
  canManage = false
  const view = await mount(actions())

  try {
    await settle(() => Boolean(find(view, 'Histórico de versões')), 'the history button')
    await act(async () => button(view, 'Histórico de versões').click())
    await settle(() => text(view).includes('O que mudou da versão 2'), 'the comparison')
    assert.equal(find(view, 'Restaurar versão'), undefined)
  } finally {
    await view.close()
  }
  queryClient.clear()
  history = false
  const old = await mount(actions())

  try {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
    assert.equal(find(old, 'Histórico de versões'), undefined)
  } finally {
    await old.close()
  }
})

test('the trash lists who deleted what and when it goes, restores it and deletes it for good after a confirmation', async () => {
  const view = await mount(createElement(DeliverableTrashButton, { teamId: team, projectId }))

  try {
    await settle(() => Boolean(find(view, 'Lixeira')), 'the trash button')
    await act(async () => button(view, 'Lixeira').click())
    await settle(() => text(view).includes('Rascunho apagado'), 'the trash')
    assert.match(text(view), /Apagado por Bia/)
    assert.match(text(view), /Será apagado de vez em/)
    await act(async () => button(view, 'Restaurar').click())
    await settle(
      () => messages.includes('“Rascunho apagado” voltou para os entregáveis'),
      'restore',
    )
    await act(async () => button(view, 'Apagar para sempre').click())
    assert.match(text(view), /Apagar “Rascunho apagado” de vez\?/)
    await act(async () => button(view, 'ok:Apagar para sempre').click())
    await settle(() => ops.some((op) => op.kind === 'purgeTrashedDeliverable'), 'purge')
    assert.deepEqual(
      ops.filter((op) => op.kind.includes('Trashed')),
      [
        { kind: 'restoreTrashedDeliverable', projectId, deliverableId },
        { kind: 'purgeTrashedDeliverable', projectId, deliverableId },
      ],
    )
  } finally {
    await view.close()
  }
})

test('the trash offers nothing to someone who cannot change the deliverable, and an older server has none', async () => {
  canManage = false
  const view = await mount(createElement(DeliverableTrashButton, { teamId: team, projectId }))

  try {
    await settle(() => Boolean(find(view, 'Lixeira')), 'the trash button')
    await act(async () => button(view, 'Lixeira').click())
    await settle(() => text(view).includes('Rascunho apagado'), 'the trash')
    assert.equal(find(view, 'Restaurar'), undefined)
    assert.equal(find(view, 'Apagar para sempre'), undefined)
  } finally {
    await view.close()
  }
  queryClient.clear()
  history = false
  const old = await mount(createElement(DeliverableTrashButton, { teamId: team, projectId }))

  try {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
    assert.equal(old.container.textContent, '')
  } finally {
    await old.close()
  }
})
