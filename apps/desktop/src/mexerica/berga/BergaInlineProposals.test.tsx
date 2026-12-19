import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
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
const answered: { id: string; accept: boolean }[] = []

Object.assign(dom, {
  api: {
    mexericaBerga: (_teamId: string, op: BergaOperation): Promise<BergaResponse> => {
      if (op.kind === 'tower') {
        return Promise.resolve({
          ok: true,
          value: { items: [], nextCursor: null, requests: [], bots: [], proposals, asOf: '' },
        })
      }
      if (op.kind === 'answer') {
        answered.push({ id: op.id, accept: op.accept })
        proposals = proposals.filter((item) => item.id !== op.id)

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
  proposals = []
  dom.document.body.innerHTML = ''
})

async function render(sessionId = 'berga-1') {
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
    unmount: () => act(async () => root.unmount()),
  }
}

test('shows pending bot proposals for this Berga session, ignores handoffs, and approves all', async () => {
  proposals = [
    {
      id: 'p1',
      kind: 'bot',
      name: 'Gentileza',
      role: 'Full instructions here',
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
      id: 'p-handoff',
      kind: 'handoff',
      name: 'Vendoca',
      role: 'Send quote',
      originSessionId: 'berga-1',
      createdAt: '2026-12-19T00:00:02Z',
    },
  ]

  const view = await render('berga-1')
  const text = view.host.textContent ?? ''

  assert.match(text, /Gentileza/)
  assert.match(text, /Customer care and quotes/)
  assert.match(text, /Agendrica/)
  assert.doesNotMatch(text, /Vendoca/)
  assert.match(text, /No external access until you allow it/)

  await view.click('Create all 2 Bots')
  assert.deepEqual(answered, [
    { id: 'p1', accept: true },
    { id: 'p2', accept: true },
  ])
  await view.unmount()
})
