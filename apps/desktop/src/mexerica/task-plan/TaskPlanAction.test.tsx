import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { PlanChange, PlanScope, PlanView } from './contract'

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
notifyManager.setScheduler(queueMicrotask)

const writes: PlanChange[] = []
const ready: PlanView = { version: 1, owner: true, canSubmit: true, plan: null }
let answer: PlanView | null = null

Object.assign(dom, {
  api: {
    mexericaTaskPlan: async (scope: PlanScope, change?: PlanChange) => {
      assert.deepEqual(scope, { teamId: 'team', sessionId: 'task', userId: 'viewer' })
      if (change) writes.push(change)

      return answer
    },
  },
})
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'viewer' }) }))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { TaskPlanAction } = await import('./TaskPlanAction')

const body = dom.document.body
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

body.append(container)

async function show(view: PlanView | null) {
  answer = view
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<TaskPlanAction teamId="team" sessionId="task" />))
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  writes.length = 0
})

function button(label: string) {
  return [...body.querySelectorAll('button')].find((item) => item.textContent === label)
}

const click = (label: string) =>
  act(async () => {
    const found = button(label)

    assert.ok(found, `Missing ${label}`)
    found.click()
  })

async function type(selector: string, value: string) {
  const field = body.querySelector(selector)
  const proto =
    field instanceof dom.HTMLTextAreaElement ? dom.HTMLTextAreaElement : dom.HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set

  assert.ok(field && setter)
  await act(async () => {
    setter.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('an old server has no task plan button', async () => {
  await show(null)
  assert.equal(button('Task plan'), undefined)
})

test('pasting a plan needs a separate approval before evidence can be sent and reviewed', async () => {
  await show(ready)
  await click('Task plan')
  assert.equal(button('Save')?.disabled, true)
  await type('input', 'Prepare guide')
  await type('textarea', 'Draft\nReview')
  const draft = { goal: 'Prepare guide', steps: ['Draft', 'Review'] }
  const plan = {
    goal: draft.goal,
    status: 'proposed' as const,
    revision: 1,
    steps: draft.steps.map((title) => ({ title, accepted: false })),
  }

  answer = { ...ready, plan }
  await click('Save')
  assert.deepEqual(writes, [{ action: 'draft', ...draft, revision: 0 }])
  assert.equal(button('Submit evidence'), undefined)
  answer = { ...ready, plan: { ...plan, revision: 2, status: 'active' } }
  await click('Approve')
  assert.equal(button('Submit evidence')?.disabled, true)
  assert.equal(button('Accept step'), undefined)
  await type('textarea', 'Draft delivered')
  answer = {
    ...ready,
    plan: {
      ...plan,
      revision: 3,
      status: 'active',
      steps: [
        { title: 'Draft', accepted: false, evidence: 'Draft delivered' },
        { title: 'Review', accepted: false },
      ],
    },
  }
  await click('Submit evidence')
  assert.ok(button('Accept step'))
  assert.ok(button('Request changes'))
  assert.deepEqual(writes.slice(1), [
    { action: 'approve', revision: 1 },
    { action: 'submit', evidence: 'Draft delivered', revision: 2 },
  ])
})

test('a contributor can submit evidence but cannot approve, cancel, or pause', async () => {
  await show({
    ...ready,
    owner: false,
    plan: {
      revision: 4,
      status: 'active',
      goal: 'Goal',
      steps: [{ title: 'First', accepted: false }],
    },
  })
  await click('Task plan')
  assert.ok(button('Submit evidence'))
  for (const label of ['Approve', 'Cancel plan', 'Pause', 'Accept step'])
    assert.equal(button(label), undefined)
})
