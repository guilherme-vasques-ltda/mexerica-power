import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AreaTask } from './model'
import type { Plan } from '../plugins/contract'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')

const calls: unknown[][] = []
let steerFails: string | null = null
const real = await import('../../api')

mock.module('../../api', () => ({
  ...real,
  api: {
    ...real.api,
    agentSteerConversation: async (...args: unknown[]) => {
      calls.push(['steer', ...args])
      if (steerFails) throw Object.assign(new Error('refused'), { code: steerFails })

      return { ok: true, messageId: 'm1' }
    },
    agentCancelRuntime: async (...args: unknown[]) => {
      calls.push(['stop', ...args])

      return { ok: true, status: 'stopped' }
    },
  },
  parseAtlasError: (error: { code?: string }) => ({ code: error.code ?? 'unknown' }),
}))
const { NativeTaskDialog } = await import('./NativeTaskDialog')
const { plansFor } = await import('./model')

const task = (extra: Partial<AreaTask> = {}): AreaTask => ({
  ref: 'task:s1',
  title: 'Fix the menu',
  state: 'working',
  who: 'Ada',
  lastActivityAt: null,
  source: 'native',
  sessionId: 's1',
  own: true,
  ...extra,
})

async function open(t: AreaTask) {
  const container = dom.document.createElement('div')
  const opened: unknown[][] = []
  let closed = 0

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(NativeTaskDialog, {
        teamId: 'team',
        task: t,
        onOpenConversation: (id: string) => opened.push(['open', id]),
        onClose: () => closed++,
      }),
    ),
  )
  const dialog = () => dom.document.querySelector('[role="dialog"]')!
  const button = (label: string) =>
    [...dialog().querySelectorAll('button')].find((b) => b.textContent === label)

  return {
    dialog,
    button,
    opened,
    closed: () => closed,
    type: async (value: string) => {
      const input = dialog().querySelector('input')!

      await act(() => {
        Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          value,
        )
        input.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
      })
    },
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('an own working task takes an instruction without stopping, sent once', async () => {
  calls.length = 0
  steerFails = null
  const view = await open(task())

  try {
    assert.equal(view.button('Send')?.disabled, true)
    await view.type('  Use the blue theme  ')
    await act(async () => {
      view.button('Send')!.click()
      view.button('Send')!.click()
    })
    assert.deepEqual(calls, [['steer', 's1', 'Use the blue theme', 'team']])
    assert.match(view.dialog().textContent ?? '', /Instruction sent\./)
  } finally {
    await view.close()
  }
})

test('an instruction the task cannot take says so, and nothing is claimed as sent', async () => {
  calls.length = 0
  steerFails = 'runtime_steering_unavailable'
  const view = await open(task())

  try {
    await view.type('Hurry up')
    await act(async () => view.button('Send')!.click())
    assert.match(view.dialog().textContent ?? '', /cannot take an instruction now/)
    assert.doesNotMatch(view.dialog().textContent ?? '', /Instruction sent/)
  } finally {
    steerFails = null
    await view.close()
  }
})

test('stopping asks first; only the confirmation stops it', async () => {
  calls.length = 0
  const view = await open(task())

  try {
    await act(async () => view.button('Stop for now')!.click())
    assert.deepEqual(calls, [])
    assert.match(view.dialog().textContent ?? '', /you can continue it later/)
    await act(async () => view.button('Cancel')!.click())
    assert.deepEqual(calls, [])
    await act(async () => view.button('Stop for now')!.click())
    const confirm = [...view.dialog().querySelectorAll('[role="group"] button')][0]!

    await act(async () => (confirm as unknown as HTMLButtonElement).click())
    assert.deepEqual(calls, [['stop', 's1', 'team']])
    assert.match(view.dialog().textContent ?? '', /Stop requested/)
    assert.equal(view.dialog().querySelector('input'), null)
  } finally {
    await view.close()
  }
})

test('someone else’s task, or one not working, only opens the conversation', async () => {
  for (const [t, label] of [
    [task({ own: false }), 'View'],
    [task({ state: 'waiting' }), 'Reply'],
    [task({ state: 'stopped' }), 'Continue'],
    [task({ state: 'stopped', own: false }), 'View'],
  ] as const) {
    calls.length = 0
    const view = await open(t)

    try {
      assert.equal(view.button('Stop for now'), undefined)
      assert.equal(view.dialog().querySelector('input'), null)
      await act(async () => view.button(label)!.click())
      assert.deepEqual(view.opened, [['open', 's1']])
      assert.equal(view.closed(), 1)
      assert.deepEqual(calls, [])
    } finally {
      await view.close()
    }
  }
})

test('a Capy conversation shows only the plans that sent work to it, newest first', () => {
  const plan = (id: string, at: string, extra: Partial<Plan> = {}, remote = 'thread_1'): Plan => ({
    id,
    revision: 'r',
    sessionId: 's',
    botId: 'b',
    project: 'Checkout',
    state: 'active',
    createdAt: at,
    steps: [
      {
        destination: 'c1',
        prompt: 'p',
        result: false,
        label: 'Checkout',
        status: 'running',
        remote: { id: remote, status: 'running' },
      },
    ],
    ...extra,
  })
  const plans = [
    plan('old', '2026-12-01T00:00:00Z'),
    plan('follow', '2026-12-02T00:00:00Z', { state: 'draft', action: 'followUp' }),
    plan('cancelled', '2026-12-03T00:00:00Z', { state: 'cancelled' }),
    plan('other', '2026-12-04T00:00:00Z', {}, 'thread_2'),
  ]

  assert.deepEqual(
    plansFor(plans, 'c1', 'thread_1').map((p) => p.id),
    ['follow', 'old'],
  )
  assert.deepEqual(plansFor(plans, 'c2', 'thread_1'), [])
})
