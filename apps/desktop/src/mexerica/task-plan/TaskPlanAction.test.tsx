import assert from 'node:assert/strict'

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

const { notifyManager, timeoutManager } = await import('@tanstack/react-query')

notifyManager.setScheduler(queueMicrotask)

const polls = new Map<ReturnType<typeof setInterval>, () => void>()

timeoutManager.setTimeoutProvider({
  setTimeout: (callback, delay) => setTimeout(callback, delay === 1000 ? 0 : delay),
  clearTimeout,
  setInterval: (callback, delay) => {
    const timer = setInterval(callback, delay)

    if (delay === 30_000) polls.set(timer, callback)

    return timer
  },
  clearInterval: (timer) => {
    polls.delete(timer)
    clearInterval(timer)
  },
})

class AtlasHttpError extends Error {
  constructor(readonly status: number) {
    super('Test response')
  }
}

const writes: PlanChange[] = []
const ready: PlanView = { version: 1, owner: true, canSubmit: true, plan: null }
const proposed = (goal: string): PlanView => ({
  ...ready,
  plan: {
    revision: 1,
    status: 'proposed',
    goal,
    steps: [{ title: 'Existing step', accepted: false }],
  },
})
const reviewable = (revision: number, evidence: string) => ({
  ...ready,
  supportsReturnReason: true,
  plan: {
    revision,
    status: 'active' as const,
    goal: 'Shared goal',
    steps: [{ title: 'First', accepted: false, evidence }],
  },
})
let answer: PlanView | null = null
let failure: Error | undefined
let writeFailure: Error | undefined
let viewer = 'viewer'

mock.module('../../../electron/agent/http.ts', () => ({
  AtlasHttpError,
  agentAccount: async () => ({ userId: viewer }),
  callJson: async (method: string, route: string, change?: PlanChange) => {
    assert.equal(route, '/teams/team/mexerica-task-plans/task')
    if (method === 'POST' && change) {
      writes.push(change)
      if (writeFailure) throw writeFailure
    }
    if (failure) throw failure

    return answer
  },
}))

const sender = { mainFrame: { url: 'app://./index.html' }, getType: () => 'window' }

mock.module('electron', () => ({
  BrowserWindow: { fromWebContents: (contents: unknown) => contents === sender },
}))

const { taskPlanChannels } = await import('../../../electron/mexerica/task-plan')
const requestTaskPlan = taskPlanChannels['agent:mexericaTaskPlan']
const event = { sender, senderFrame: sender.mainFrame } as unknown as Parameters<
  typeof requestTaskPlan
>[0]

Object.assign(dom, {
  api: {
    mexericaTaskPlan: (scope: PlanScope, change?: PlanChange) =>
      requestTaskPlan(event, scope, change),
  },
})
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: viewer }) }))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { TaskPlanAction } = await import('./TaskPlanAction')

const body = dom.document.body
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

body.append(container)

const render = () => act(async () => root.render(<TaskPlanAction teamId="team" sessionId="task" />))

async function show(view: PlanView | null) {
  answer = view
  root = createRoot(container as unknown as HTMLElement)
  await render()
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  viewer = 'viewer'
  failure = undefined
  writeFailure = undefined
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

async function poll() {
  const [callback] = polls.values()

  assert.ok(callback, 'The task plan should still be polling')
  await act(async () => {
    callback()
    const query = queryClient
      .getQueryCache()
      .find({ queryKey: queryKeys.taskPlan('team', 'task', viewer) })

    await query?.promise?.catch(() => null)
  })
}

test('a failed periodic read preserves the open draft through network recovery', async () => {
  await show(ready)
  await click('Job plan')
  await type('input', 'Draft goal')
  await type('textarea', 'Draft step')
  failure = new Error('The network request timed out')
  await poll()
  assert.equal(body.querySelector('input')?.value, 'Draft goal')
  assert.equal(body.querySelector('textarea')?.value, 'Draft step')

  failure = new AtlasHttpError(503)
  await poll()
  assert.equal(body.querySelector('textarea')?.value, 'Draft step')

  failure = undefined
  await poll()
  assert.equal(
    queryClient.getQueryState(queryKeys.taskPlan('team', 'task', viewer))?.status,
    'success',
  )
  assert.equal(body.querySelector('input')?.value, 'Draft goal')
  assert.equal(body.querySelector('textarea')?.value, 'Draft step')
  assert.deepEqual(writes, [])
})

test('a refused periodic read closes the editor and deletes its draft', async () => {
  await show(proposed('Existing goal'))
  await click('Job plan')
  await click('Edit')
  await type('input', 'Local draft')
  failure = new AtlasHttpError(403)
  await poll()
  assert.equal(button('Job plan'), undefined)
  assert.equal(body.querySelector('input'), null)
  assert.equal(queryClient.getQueryData(queryKeys.taskPlan('team', 'task', viewer)), null)

  failure = undefined
  await act(async () => queryClient.refetchQueries())
  assert.equal(body.querySelector('input'), null)
  await click('Job plan')
  await click('Edit')
  assert.equal(body.querySelector('input')?.value, 'Existing goal')
})

test('losing edit access hides the draft but leaves the shared plan readable', async () => {
  const view = proposed('Shared goal')

  await show(view)
  await click('Job plan')
  await click('Edit')
  await type('input', 'Local draft')
  answer = { ...view, owner: false }
  await poll()
  assert.equal(body.querySelector('input'), null)
  assert.equal(button('Edit'), undefined)
  assert.match(body.textContent, /Shared goal/u)
})

test('a refused save closes the editor without resending the draft', async () => {
  await show(ready)
  await click('Job plan')
  await type('input', 'Local draft')
  await type('textarea', 'One step')
  writeFailure = new AtlasHttpError(403)
  await click('Save')
  assert.equal(button('Job plan'), undefined)
  assert.equal(body.querySelector('input'), null)
  assert.deepEqual(writes, [
    { action: 'draft', goal: 'Local draft', steps: ['One step'], revision: 0 },
  ])
})

test('a write conflict fetches the new revision without resending the draft', async () => {
  await show(ready)
  await click('Job plan')
  await type('input', 'Local draft')
  await type('textarea', 'One step')
  answer = proposed('Remote plan')
  writeFailure = new AtlasHttpError(409)
  await click('Save')
  assert.deepEqual(writes, [
    { action: 'draft', goal: 'Local draft', steps: ['One step'], revision: 0 },
  ])
  assert.match(body.textContent, /Remote plan/u)
  assert.equal(body.querySelector('input'), null)
  await click('Edit')
  assert.equal(body.querySelector('input')?.value, 'Remote plan')
})

test('switching accounts on the same task cannot reopen the first draft', async () => {
  const firstView = proposed('First account plan')

  await show(firstView)
  await click('Job plan')
  await click('Edit')
  await type('input', 'First account draft')
  viewer = 'another-viewer'
  answer = proposed('Second account plan')
  await render()
  assert.equal(body.querySelector('input'), null)
  await click('Job plan')
  await click('Edit')
  assert.equal(body.querySelector('input')?.value, 'Second account plan')
  await type('input', 'Second account draft')

  viewer = 'viewer'
  answer = firstView
  await render()
  assert.equal(body.querySelector('input'), null)
  await click('Job plan')
  await click('Edit')
  assert.equal(body.querySelector('input')?.value, 'First account plan')
  assert.deepEqual(writes, [])
})

test('an old server has no task plan button', async () => {
  await show(null)
  assert.equal(button('Job plan'), undefined)
})

test('pasting a plan needs a separate approval before evidence can be sent and reviewed', async () => {
  await show(ready)
  await click('Job plan')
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
      steps: [
        {
          title: 'First',
          accepted: false,
          lastReturn: { evidence: 'Incomplete outline', reason: 'Add the outline link.' },
        },
      ],
    },
  })
  await click('Job plan')
  assert.equal(button('Submit evidence')?.disabled, true)
  assert.match(body.textContent, /Last returned evidence.*Incomplete outline/u)
  assert.match(body.textContent, /Reason.*Add the outline link\./u)
  assert.equal(body.querySelector('textarea')?.value, '')
  for (const label of ['Approve', 'Cancel plan', 'Pause', 'Accept step', 'Request changes'])
    assert.equal(button(label), undefined)
})

test('the owner can return evidence with a reason and see it alongside a new submission', async () => {
  const previous = reviewable(3, 'First draft')
  const lastReturn = { evidence: 'First draft', reason: 'Add a link.' }

  await show(previous)
  await click('Job plan')
  await click('Request changes')
  assert.deepEqual(writes, [])
  assert.equal(body.querySelector('input')?.maxLength, 300)
  await type('input', '  Add a link.  ')
  answer = {
    ...previous,
    plan: {
      ...previous.plan,
      revision: 4,
      steps: [{ title: 'First', accepted: false, lastReturn }],
    },
  }
  await click('Request changes')
  assert.deepEqual(writes, [{ action: 'return', reason: 'Add a link.', revision: 3 }])
  assert.equal(body.querySelector('input'), null)
  assert.equal(button('Submit evidence')?.disabled, true)
  assert.equal(button('Accept step'), undefined)
  assert.match(body.textContent, /Last returned evidence.*First draft.*Add a link\./u)

  const revised = reviewable(5, 'Updated draft')

  answer = {
    ...revised,
    plan: {
      ...revised.plan,
      steps: revised.plan.steps.map((step) => ({ ...step, lastReturn })),
    },
  }
  await poll()
  assert.match(body.querySelector('dl')?.textContent ?? '', /First draft.*Add a link\./u)
  assert.match(body.textContent, /Updated draft/u)
  assert.ok(button('Accept step'))
})

test('a stale return reloads evidence and does not resend the reason', async () => {
  await show(reviewable(3, 'First draft'))
  await click('Job plan')
  await click('Request changes')
  await type('input', 'Already addressed')
  answer = reviewable(5, 'Updated draft')
  writeFailure = new AtlasHttpError(409)
  await click('Request changes')

  assert.deepEqual(writes, [{ action: 'return', reason: 'Already addressed', revision: 3 }])
  assert.equal(body.querySelector('input'), null)
  assert.match(body.textContent, /Updated draft/u)
  await click('Request changes')
  assert.equal(body.querySelector('input')?.value, '')
  assert.equal(writes.length, 1)
})

test('an older server still accepts a return without a reason field', async () => {
  const { plan } = reviewable(3, 'First draft')

  await show({ ...ready, plan })
  await click('Job plan')
  await click('Request changes')
  assert.equal(body.querySelector('input'), null)
  assert.deepEqual(writes, [{ action: 'return', revision: 3 }])
})
