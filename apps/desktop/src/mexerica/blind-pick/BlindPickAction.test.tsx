import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { BLIND_PICK_CRITERIA } from './contract'

import type { BlindPickAccountScope, BlindPickOp, BlindPickResponse } from './contract'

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

const ops: BlindPickOp[] = []
const openedSessions: string[] = []

const openView = {
  id: 'bp-101',
  sourceSessionId: 'task-1',
  status: 'open' as const,
  revision: 1,
  promptSummary: 'Client contract review',
  criteria: [...BLIND_PICK_CRITERIA],
  antiLengthBias: true as const,
  createdAt: '2026-12-19T12:00:00.000Z',
  options: [
    { optionId: 'A' as const, text: 'Blinded draft from second run' },
    { optionId: 'B' as const, text: 'Blinded draft from first run' },
  ],
}

const revealedView = {
  ...openView,
  status: 'picked' as const,
  revision: 2,
  choice: 'A' as const,
  checks: {
    complete: true,
    format: true,
    grounded: true,
    numbers: true,
    ready: true,
    clean: true,
  },
  note: 'All clauses verified',
  revealedAt: '2026-12-19T12:05:00.000Z',
  winnerSessionId: 'task-2',
  options: [
    {
      optionId: 'A' as const,
      text: 'Blinded draft from second run',
      sessionId: 'task-2',
      label: 'Secret Origin Beta',
    },
    {
      optionId: 'B' as const,
      text: 'Blinded draft from first run',
      sessionId: 'task-1',
      label: 'Secret Origin Alpha',
    },
  ],
}

Object.assign(dom, {
  api: {
    agentListConversations: async () => ({
      conversations: [
        { sessionId: 'task-1', title: 'Secret Origin Alpha' },
        { sessionId: 'task-2', title: 'Secret Origin Beta' },
      ],
      nextCursor: null,
    }),
    mexericaBlindPick: async (
      _scope: BlindPickAccountScope,
      op: BlindPickOp,
    ): Promise<BlindPickResponse> => {
      ops.push(op)
      if (op.kind === 'list') return { ok: true, value: { items: [] } }
      if (op.kind === 'create') return { ok: true, value: openView }
      if (op.kind === 'pick') return { ok: true, value: revealedView }

      return { ok: true, value: openView }
    },
  },
})

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'user-1' }) }))

const { createRoot } = await import('react-dom/client')
const { BlindPickAction } = await import('./BlindPickAction')

const body = dom.document.body
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

body.append(container)

afterEach(async () => {
  await act(async () => root.unmount())
  ops.length = 0
  openedSessions.length = 0
})

function findButton(label: string) {
  return [...body.querySelectorAll('button')].find((btn) => btn.textContent?.includes(label))
}

async function clickButton(label: string) {
  const btn = findButton(label)

  assert.ok(btn, `Expected button "${label}"`)
  await act(async () => {
    btn.click()
  })
}

async function typeField(element: Element | null, value: string) {
  const proto =
    element instanceof dom.HTMLTextAreaElement ? dom.HTMLTextAreaElement : dom.HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set

  assert.ok(element && setter, 'Expected editable field')
  await act(async () => {
    setter.call(element, value)
    element.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('shows 2x opt-in warning, hides origins while open, and reveals winner after pick', async () => {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => {
    root.render(
      <BlindPickAction
        teamId="team-1"
        sessionId="task-1"
        onOpenSession={(id) => openedSessions.push(id)}
      />,
    )
  })

  await clickButton('Blind comparison')
  assert.match(body.textContent, /roughly 2× AI credits and time\. Always opt-in\./u)

  const textareas = [...body.querySelectorAll('textarea')]

  assert.equal(textareas.length, 2)
  await typeField(textareas[0], 'Blinded draft from first run')
  await typeField(textareas[1], 'Blinded draft from second run')

  await clickButton('Start blind comparison')
  assert.equal(
    ops.some((op) => op.kind === 'create'),
    true,
  )

  // Strict blinding in DOM while open: no task title or session ID anywhere.
  assert.match(body.textContent, /Length and decorative formatting do not earn points\./u)
  assert.match(body.textContent, /Option A/u)
  assert.match(body.textContent, /Option B/u)
  assert.doesNotMatch(body.textContent, /Secret Origin Alpha/u)
  assert.doesNotMatch(body.textContent, /Secret Origin Beta/u)
  assert.doesNotMatch(body.innerHTML, /Secret Origin Alpha/u)
  assert.doesNotMatch(body.innerHTML, /Secret Origin Beta/u)

  // Toggle checklist items and choose Option A.
  const checkboxes = [...body.querySelectorAll('[role="checkbox"]')]

  assert.equal(checkboxes.length, 6)
  for (const box of checkboxes) {
    await act(async () => {
      ;(box as unknown as HTMLElement).click()
    })
  }

  await clickButton('Choose Option A')
  assert.equal(
    ops.some((op) => op.kind === 'pick'),
    true,
  )

  // Revealed state shows origins, winner label, and opens winning task.
  assert.match(body.textContent, /Option A won/u)
  assert.match(body.textContent, /Secret Origin Beta/u)
  assert.match(body.textContent, /Secret Origin Alpha/u)

  await clickButton('Open winning task')
  assert.deepEqual(openedSessions, ['task-2'])
})
