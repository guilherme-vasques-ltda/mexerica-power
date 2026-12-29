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
const opened: string[] = []
let history = true
let drive = false
const copies: unknown[] = []
let approvals = false
let approved = false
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
    mexericaDrive: async (team: string, op: { kind: string; input: unknown }) => {
      assert.equal(team === 'team-a' || team === '', true)
      if (op.kind === 'capabilities')
        return { ok: true, value: { botStorageDocuments: drive, driveApprovedCopies: drive } }
      if (op.kind === 'create') {
        copies.push(op.input)

        return { ok: true, value: { id: 'copy' } }
      }
      throw new Error('No other Drive action expected')
    },
    mexericaProjects: async (_teamId: string, raw: ProjectOperation): Promise<ProjectResponse> => {
      if (raw.kind === 'capabilities')
        return {
          ok: true,
          value: {
            projects: 1,
            deliverables: 1,
            ...(approvals ? { deliverableApprovals: 1 } : {}),
            ...(history ? { deliverableHistory: 1 } : {}),
          },
        }
      const op = raw as DeliverablesOperation

      ops.push(op)
      switch (op.kind) {
        case 'deliverable':
          return { ok: true, value: { item: item() } }
        case 'deliverableVersions':
          return { ok: true, value: { items: [3, 2, 1].map((n) => version(n)) } }
        case 'decideApproval':
          approved = op.expectedApproval === null

          return { ok: true, value: {} }
        case 'deliverableVersion':
          return {
            ok: true,
            value: {
              item: {
                ...version(op.revision, 'bot'),
                ...(approved ? { approval: { id: 'approval', userId: 'owner', at } } : {}),
                content: 'um\ndois\ntrês',
              },
            },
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
mock.module('../../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))
mock.module('./DeliverableSubpage', () => ({
  DeliverableSubpage: (props: { item?: { title: string }; label: string; children: ReactNode }) =>
    createElement(
      'main',
      null,
      createElement(
        'nav',
        null,
        ['Entregáveis', props.item?.title, props.label].filter(Boolean).join(' › '),
      ),
      props.children,
    ),
}))
mock.module('../../../components/Modal', () => ({
  Modal: ({ children }: { children: ReactNode }) => children,
}))
mock.module('../../../components/ConfirmDialog', () => ({
  ConfirmDialog: (props: {
    open: boolean
    title: string
    confirmLabel: string
    onConfirm: () => void
  }) =>
    props.open
      ? createElement(
          'div',
          { role: 'alertdialog' },
          createElement('p', null, props.title),
          createElement('button', { onClick: props.onConfirm }, `ok:${props.confirmLabel}`),
        )
      : null,
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { DeliverableActions, DeliverableHistoryPage } = await import('./DeliverableHistory')
const { DeliverableTrashButton, DeliverableTrashPage } = await import('./DeliverableTrash')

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
const historyPage = () =>
  createElement(DeliverableHistoryPage, {
    teamId: team,
    projectId,
    deliverableId,
    onOpenConversation: (id: string) => conversations.push(id),
  })
const trashPage = () => createElement(DeliverableTrashPage, { teamId: team, projectId })
const buttons = () =>
  createElement(
    'div',
    null,
    createElement(DeliverableActions, { teamId: team, item: item() }),
    createElement(DeliverableTrashButton, { teamId: team, projectId }),
  )

async function within(
  node: ReturnType<typeof createElement>,
  check: (view: { container: Element }) => Promise<void>,
) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(async () => root.render(node))
    await check({ container })
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
}

afterEach(() => {
  queryClient.clear()
  approvals = false
  approved = false
  drive = false
  copies.length = 0
  history = true
  canManage = true
  ops.length = 0
  messages.length = 0
  conversations.length = 0
  opened.length = 0
})

test('only an explicit confirmation copies version two into personal Drive, with private provenance and no sharing', async () => {
  drive = true
  approvals = true
  approved = true
  await within(historyPage(), async (view) => {
    await settle(() => Boolean(find(view, 'Salvar no Drive')), 'approval')
    await act(async () => button(view, 'Salvar no Drive').click())
    assert.deepEqual(copies, [])
    assert.match(text(view), /Documento do Drive pessoal/u)
    await act(async () => button(view, 'Criar').click())
    await settle(() => copies.length === 1, 'copy')
    assert.deepEqual(copies, [
      {
        scope: 'personal',
        approvedSource: { projectId, deliverableId, revision: 2, receipt: 'approval' },
        title: 'Cópia de Projeto v2 · Plano',
        folder: '',
        template: false,
        content: 'um\ndois\ntrês',
      },
    ])
  })
})

test('an approval revoked while the dialog was open blocks the private copy', async () => {
  drive = true
  approvals = true
  approved = true
  await within(historyPage(), async (view) => {
    await settle(() => Boolean(find(view, 'Salvar no Drive')), 'approval')
    await act(async () => button(view, 'Salvar no Drive').click())
    approved = false
    await act(async () => button(view, 'Criar').click())
    await settle(() => Boolean(view.container.querySelector('[role=alert]')), 'blocked')
    assert.deepEqual(copies, [])
  })
})

test('approve a displayed version and revoke its precise receipt without restoring it', async () => {
  approvals = true
  await within(historyPage(), async (view) => {
    await settle(() => Boolean(find(view, 'Aprovar esta versão')), 'full review')
    assert.match(text(view), /um\ndois\ntrês/u)
    await act(async () => button(view, 'Aprovar esta versão').click())
    await settle(() => Boolean(find(view, 'Revogar')), 'receipt')
    await act(async () => button(view, 'Revogar').click())
    await settle(() => Boolean(find(view, 'Aprovar esta versão')), 'revocation')
    assert.deepEqual(
      ops
        .filter((op) => op.kind === 'decideApproval')
        .map((op) => [op.revision, op.expectedApproval]),
      [
        [2, null],
        [2, 'approval'],
      ],
    )
  })
})

test('the history page lists who saved each version, compares one with the current text and restores it on top', () =>
  within(historyPage(), async (view) => {
    await settle(() => text(view).includes('O que mudou da versão 2'), 'the comparison')
    for (const seen of [
      /Entregáveis › Plano novo › Histórico de versões/,
      /Versão atual · v3/,
      /Bia/,
      /Agente/,
      /Linha removidadois(?! novo)/,
      /Linha adicionadadois novo/,
      /Linha removidaPlano/,
      /Linhas alteradas: 2 · novas: 0 · removidas: 0/,
    ])
      assert.match(text(view), seen)
    assert.deepEqual(
      [...view.container.querySelectorAll('del, ins')].map((mark) => mark.textContent),
      ['novo', 'novo'],
    )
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
    assert.match(opened.at(-1) ?? '', new RegExp(`/deliverables/${deliverableId}$`))
  }))

test('the trash page lists who deleted what and when it goes, restores it and deletes it for good after a confirmation', () =>
  within(trashPage(), async (view) => {
    await settle(() => text(view).includes('Rascunho apagado'), 'the trash')
    assert.match(text(view), /Entregáveis › Lixeira/)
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
  }))

test('the history and trash buttons open their pages, and an older server shows neither', async () => {
  await within(buttons(), async (view) => {
    await settle(() => Boolean(find(view, 'Lixeira')), 'the buttons')
    await act(async () => button(view, 'Histórico de versões').click())
    await act(async () => button(view, 'Lixeira').click())
    assert.match(opened[0] ?? '', new RegExp(`/deliverables/${deliverableId}/history$`))
    assert.match(opened[1] ?? '', new RegExp(`/projects/${projectId}/deliverables/trash$`))
  })
  queryClient.clear()
  history = false
  await within(buttons(), async (view) => {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
    assert.equal(view.container.textContent, '')
  })
})

test('someone who cannot change the deliverable compares and sees the trash but never restores or deletes', async () => {
  canManage = false
  await within(historyPage(), async (view) => {
    await settle(() => text(view).includes('O que mudou da versão 2'), 'the comparison')
    assert.equal(find(view, 'Restaurar versão'), undefined)
  })
  await within(trashPage(), async (view) => {
    await settle(() => text(view).includes('Rascunho apagado'), 'the trash')
    assert.equal(find(view, 'Restaurar'), undefined)
    assert.equal(find(view, 'Apagar para sempre'), undefined)
  })
})
