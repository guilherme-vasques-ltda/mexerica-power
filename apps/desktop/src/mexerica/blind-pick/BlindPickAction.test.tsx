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
let pickConflict = false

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
    { optionId: 'A' as const, text: 'Server-loaded draft from second run' },
    { optionId: 'B' as const, text: 'Server-loaded draft from first run' },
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
      text: 'Server-loaded draft from second run',
      sessionId: 'task-2',
      label: 'Secret Origin Beta',
    },
    {
      optionId: 'B' as const,
      text: 'Server-loaded draft from first run',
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
        { sessionId: 'ext-1', title: 'Slack Bridge Task', external: 'slack' },
        { sessionId: 'arch-1', title: 'Archived Task', archivedAt: '2026-12-01T00:00:00.000Z' },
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
      if (op.kind === 'get') return { ok: true, value: revealedView }
      if (op.kind === 'pick' && pickConflict) {
        return { ok: false, status: 409, code: 'blind_pick_closed', message: 'Already decided' }
      }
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
  pickConflict = false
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

test('sends only task IDs, filters external/archived tasks, uses equal A/B buttons, hides origins while open, and reveals winner', async () => {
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
  assert.match(
    body.textContent,
    /Running a second independent attempt \(e\.g\. with Fork\) uses roughly 2× AI credits and time\./u,
  )
  // No manual output textareas in setup, and external/archived tasks excluded.
  assert.equal(body.querySelectorAll('textarea').length, 0)
  assert.doesNotMatch(body.textContent, /Slack Bridge Task/u)
  assert.doesNotMatch(body.textContent, /Archived Task/u)

  await clickButton('Start blind comparison')
  const createOp = ops.find((op) => op.kind === 'create')

  assert.ok(createOp && createOp.kind === 'create')
  assert.deepEqual(createOp.input.candidates, ['task-1', 'task-2'])

  // Strict blinding while open, unbiased buttons, and clear checklist label.
  assert.match(body.textContent, /Length and decorative formatting do not earn points\./u)
  assert.match(body.textContent, /Review checklist for your chosen option \(6 steps\)/u)
  assert.doesNotMatch(body.innerHTML, /Secret Origin Alpha/u)
  assert.doesNotMatch(body.innerHTML, /Secret Origin Beta/u)

  const chooseA = findButton('Choose Option A')
  const chooseB = findButton('Choose Option B')

  assert.ok(chooseA && chooseB)
  assert.equal(chooseA.className, chooseB.className)

  const checkboxes = [...body.querySelectorAll('[role="checkbox"]')]

  assert.equal(checkboxes.length, 6)
  for (const box of checkboxes) {
    await act(async () => {
      ;(box as unknown as HTMLElement).click()
    })
  }

  await clickButton('Choose Option A')
  assert.match(body.textContent, /Option A won/u)
  assert.match(body.textContent, /Secret Origin Beta/u)
  assert.match(body.textContent, /Secret Origin Alpha/u)

  await clickButton('Open winning task')
  assert.deepEqual(openedSessions, ['task-2'])
})

test('409 on pick refetches the active comparison via getBlindPick even if absent from recent list', async () => {
  pickConflict = true
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => {
    root.render(<BlindPickAction teamId="team-1" sessionId="task-1" />)
  })

  await clickButton('Blind comparison')
  await clickButton('Start blind comparison')
  await clickButton('Choose Option A')

  assert.equal(
    ops.some((op) => op.kind === 'get' && op.id === 'bp-101'),
    true,
  )
  assert.match(body.textContent, /Option A won/u)
  assert.match(body.textContent, /Secret Origin Beta/u)
})
