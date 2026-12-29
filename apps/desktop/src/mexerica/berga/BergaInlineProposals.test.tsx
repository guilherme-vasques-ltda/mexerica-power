import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BergaOperation, BergaProposal, BergaResponse } from './contract'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  writable: true,
  value: dom.navigator,
})
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  writable: true,
  value: true,
})

let proposals: BergaProposal[] = []
let loopProposals: Record<string, unknown>[] = []
let failIds = new Set<string>()
const answered: { id: string; accept: boolean }[] = []
const successToasts: { title: string; action?: { label: string; onClick: () => void } }[] = []
const errorToasts: string[] = []

void mock.module('../../components/ui/toast', () => ({
  toast: {
    success: (
      title: string,
      _description?: string,
      opts?: { action?: { label: string; onClick: () => void } },
    ) => {
      successToasts.push({ title, action: opts?.action })
    },
    apiError: (title: string) => {
      errorToasts.push(title)
    },
  },
}))

Object.assign(dom, {
  api: {
    mexericaBerga: (_teamId: string, op: BergaOperation): Promise<BergaResponse> => {
      if (op.kind === 'tower') {
        return Promise.resolve({
          ok: true,
          value: {
            items: [],
            nextCursor: null,
            requests: [],
            bots: [],
            proposals,
            loopProposals,
            asOf: '',
          },
        })
      }
      if (op.kind === 'answer') {
        if (failIds.has(op.id)) return Promise.reject(new Error('boom'))
        answered.push({ id: op.id, accept: op.accept })
        proposals = proposals.filter((item) => item.id !== op.id)
        loopProposals = loopProposals.filter((item) => item.id !== op.id)

        return Promise.resolve({ ok: true, value: { sessionId: `bot-${op.id}` } })
      }

      return Promise.resolve({ ok: true, value: {} })
    },
  },
})

const { queryClient } = await import('../../lib/query/client')
const { BergaInlineProposals } = await import('./BergaInlineProposals')
const { createRoot } = await import('react-dom/client')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40))
  })

beforeEach(() => {
  queryClient.clear()
  answered.length = 0
  successToasts.length = 0
  errorToasts.length = 0
  failIds = new Set()
  proposals = []
  loopProposals = []
  dom.document.body.innerHTML = ''
})

async function render(sessionId = 'berga-1', onOpenSession?: (id: string) => void) {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  await act(async () =>
    root.render(
      createElement(BergaInlineProposals, {
        teamId: 'team-1',
        userId: 'user-1',
        sessionId,
        visible: true,
        responseRevision: '1',
        onOpenSession,
      }),
    ),
  )
  await settle()

  return {
    host,
    click: async (label: string) => {
      const btn = [...host.querySelectorAll('button')].find(
        (node) => node.textContent?.trim() === label,
      ) as unknown as HTMLButtonElement | undefined

      assert.ok(btn, `expected button "${label}"`)
      await act(async () => btn.click())
      await settle()
    },
    clickAria: async (ariaLabel: string) => {
      const btn = host.querySelector(
        `button[aria-label="${ariaLabel}"]`,
      ) as unknown as HTMLButtonElement | null

      assert.ok(btn, `expected button with aria-label "${ariaLabel}"`)
      await act(async () => btn.click())
      await settle()
    },
    unmount: () => act(async () => root.unmount()),
  }
}

test('shows pending bot proposals for this Berga session, exposes full role instructions, ignores other sessions/handoffs, and approves all', async () => {
  proposals = [
    {
      id: 'p1',
      kind: 'bot',
      name: 'Gentileza',
      role: 'Full instructions here: never send messages without owner approval.',
      summary: 'Customer care and quotes',
      avatar: 'gentileza',
      originSessionId: 'berga-1',
      createdAt: '2026-12-19T00:00:00Z',
    },
    {
      id: 'p2',
      kind: 'bot',
      name: 'Agendrica',
      role: 'Schedule and deliveries',
      avatar: 'agendrica',
      originSessionId: 'berga-1',
      createdAt: '2026-12-19T00:00:01Z',
    },
    {
      id: 'p-other',
      kind: 'bot',
      name: 'OutroChat',
      role: 'From another session',
      originSessionId: 'berga-2',
      createdAt: '2026-12-19T00:00:02Z',
    },
    {
      id: 'p-handoff',
      kind: 'handoff',
      name: 'Vendoca',
      role: 'Send quote',
      originSessionId: 'berga-1',
      createdAt: '2026-12-19T00:00:03Z',
    },
  ]

  const view = await render('berga-1')
  const text = view.host.textContent ?? ''

  assert.match(text, /Gentileza/)
  assert.match(text, /Customer care and quotes/)
  assert.match(text, /Full instructions here: never send messages without owner approval\./)
  assert.match(text, /Agendrica/)
  assert.doesNotMatch(text, /OutroChat/)
  assert.doesNotMatch(text, /Vendoca/)
  assert.match(text, /No external access until you allow it/)

  await view.click('Create all 2 Agents')
  assert.deepEqual(answered, [
    { id: 'p1', accept: true },
    { id: 'p2', accept: true },
  ])
  await view.unmount()
})

test('single create exposes toast Open action that opens the new Bot session', async () => {
  const opened: string[] = []

  proposals = [
    {
      id: 'p1',
      kind: 'bot',
      name: 'Gentileza',
      role: 'Responde clientes.',
      originSessionId: 'berga-1',
      createdAt: '2026-12-19T00:00:00Z',
    },
  ]

  const view = await render('berga-1', (id) => opened.push(id))

  await view.clickAria('Create: Gentileza')
  assert.equal(successToasts.length, 1)
  assert.equal(successToasts[0].action?.label, 'Open')
  successToasts[0].action?.onClick()
  assert.deepEqual(opened, ['bot-p1'])
  await view.unmount()
})

test('supports Not now, Dismiss all, and partial failure in Create all', async () => {
  proposals = [
    {
      id: 'p1',
      kind: 'bot',
      name: 'Gentileza',
      role: 'Atendimento',
      originSessionId: 'berga-1',
      createdAt: '2026-12-19T00:00:00Z',
    },
    {
      id: 'p2',
      kind: 'bot',
      name: 'Agendrica',
      role: 'Agenda',
      originSessionId: 'berga-1',
      createdAt: '2026-12-19T00:00:01Z',
    },
    {
      id: 'p3',
      kind: 'bot',
      name: 'Contina',
      role: 'Financeiro',
      originSessionId: 'berga-1',
      createdAt: '2026-12-19T00:00:02Z',
    },
  ]

  const view = await render('berga-1')

  await view.clickAria('Not now: Gentileza')
  assert.deepEqual(answered, [{ id: 'p1', accept: false }])

  failIds = new Set(['p3'])
  await view.click('Create all 2 Agents')
  assert.deepEqual(answered, [
    { id: 'p1', accept: false },
    { id: 'p2', accept: true },
  ])
  assert.equal(successToasts.length, 1)
  assert.equal(errorToasts.length, 1)

  // Dismiss remaining proposal after adding a second one back
  proposals = [
    {
      id: 'p3',
      kind: 'bot',
      name: 'Contina',
      role: 'Financeiro',
      originSessionId: 'berga-1',
      createdAt: '2026-12-19T00:00:02Z',
    },
    {
      id: 'p4',
      kind: 'bot',
      name: 'Vendoca',
      role: 'Vendas',
      originSessionId: 'berga-1',
      createdAt: '2026-12-19T00:00:03Z',
    },
  ]
  failIds = new Set()
  await view.unmount()
  queryClient.clear()

  const view2 = await render('berga-1')

  await view2.click('Dismiss all')
  assert.deepEqual(answered.slice(-2), [
    { id: 'p3', accept: false },
    { id: 'p4', accept: false },
  ])
  await view2.unmount()
})

test('renders loop_control proposals separately and never includes them in Create all Bots', async () => {
  proposals = [
    {
      id: 'b1',
      kind: 'bot',
      name: 'Gentileza',
      role: 'Atendimento',
      originSessionId: 'berga-1',
      createdAt: '2026-12-19T00:00:00Z',
    },
  ]
  loopProposals = [
    {
      id: 'l1',
      kind: 'loop_control',
      operation: 'pause',
      loopId: '507f1f77bcf86cd799439011',
      name: 'PR semanal',
      role: '',
      summary: {
        reason: 'PR semanal',
        status: 'active',
        checks: 2,
        maxChecks: 8,
        nextCheckAt: '2026-12-19T01:00:00Z',
        deadlineAt: '2026-12-26T00:00:00Z',
      },
      originSessionId: 'berga-1',
      createdAt: '2026-12-19T00:00:01Z',
    },
  ]

  const view = await render('berga-1')
  const text = view.host.textContent ?? ''

  assert.match(text, /Berga suggests creating a new Agent/)
  assert.doesNotMatch(text, /Create all/)
  assert.match(text, /Berga suggests changing a loop/)
  assert.match(text, /Pause this loop: PR semanal/)
  assert.match(text, /Loop check 2 of 8/)

  await view.clickAria('Pause: PR semanal')
  assert.deepEqual(answered, [{ id: 'l1', accept: true }])
  assert.equal(successToasts.length, 1)
  assert.equal(successToasts[0].title, 'Loop updated')
  await view.unmount()
})
