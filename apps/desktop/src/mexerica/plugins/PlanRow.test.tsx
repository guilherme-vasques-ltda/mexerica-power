// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Destination, Plan, PluginOp, Snapshot } from './contract'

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

const destinations: Destination[] = [
  {
    id: 'capy',
    name: 'Mexerica Power',
    target: { provider: 'capy', project: 'project_01DEMO' },
    detail: 'Visible to the team',
    grants: { bot: 'approve' },
    actions: ['followUp', 'stop'],
  },
]
const label = 'capy · project_01DEMO'
const base = {
  revision: 'r1',
  sessionId: 'private',
  botId: 'bot',
  project: 'Mexerica Power',
}
const step = { destination: 'capy', prompt: 'Review the startup time', result: false, label }
const waiting: Plan = {
  ...base,
  id: 'waiting',
  state: 'draft',
  createdAt: '2026-12-13T20:40:00.000Z',
  steps: [{ ...step, status: 'draft' }],
}
const sent: Plan = {
  ...base,
  id: 'sent',
  state: 'active',
  createdAt: '2026-12-13T20:30:00.000Z',
  steps: [{ ...step, status: 'running', remote: { id: 'jam_01RUNNING', status: 'running' } }],
}
const done: Plan = {
  ...base,
  id: 'done',
  state: 'closed',
  createdAt: '2026-12-13T20:20:00.000Z',
  steps: [{ ...step, status: 'completed', remote: { id: 'jam_01DONE', status: 'completed' } }],
}
const cancelled: Plan = {
  ...base,
  id: 'cancelled',
  state: 'cancelled',
  createdAt: '2026-12-13T20:10:00.000Z',
  steps: [{ ...step, status: 'cancelled' }],
}
let snapshot: Snapshot = { destinations, plans: [], providers: ['capy'] }

mock.module('../../components/ui/select', () => ({
  AppSelect: (props: { ariaLabel: string; value: string }) =>
    createElement('select', { 'aria-label': props.ariaLabel, value: props.value, readOnly: true }),
}))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({ data: [] }),
}))
mock.module('./queries', () => ({
  usePlugins: () => ({
    data: snapshot,
    error: null,
    refetch: () => Promise.resolve(),
    mutation: { isPending: false, error: false, mutateAsync: () => Promise.resolve() },
  }),
}))
const { PluginPlanRow } = await import('./PlanRow')
const { useChannelPluginPlans } = await import('./chatPlanRows')

async function render(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(element))

  return {
    container,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

for (const [plan, status] of [
  [sent, 'Running'],
  [done, 'Completed'],
  [cancelled, 'Cancelled'],
] as const) {
  test(`${plan.id} plan is one collapsed line without technical IDs`, async () => {
    const calls: PluginOp[] = []
    const view = await render(
      createElement(PluginPlanRow, {
        plan,
        destinations,
        busy: false,
        onOperation: async (op) => {
          calls.push(op)
        },
      }),
    )

    try {
      const toggle = view.container.querySelector('button')!

      assert.equal(toggle.getAttribute('aria-expanded'), 'false')
      assert.equal(toggle.textContent, `Development planMexerica Power · Capy · ${status}`)
      assert.equal(view.container.querySelector('article'), null)
      assert.doesNotMatch(view.container.textContent ?? '', /project_|jam_/)
      await act(() => toggle.click())
      assert.equal(toggle.getAttribute('aria-expanded'), 'true')
      const card = view.container.querySelector('article')!

      assert.match(card.textContent ?? '', /project_01DEMO/)
      const follow = [...card.querySelectorAll('button')].some(
        (item) => item.textContent === 'New instruction',
      )

      assert.equal(follow, plan.id !== 'cancelled')
      assert.deepEqual(calls, [])
    } finally {
      await view.close()
    }
  })
}

test('only a plan waiting for confirmation stays pinned; the rest become timeline rows', async () => {
  snapshot = { ...snapshot, plans: [waiting, sent, done, cancelled] }
  let result: ReturnType<typeof useChannelPluginPlans> | undefined
  const Probe = () => {
    result = useChannelPluginPlans(
      { teamId: 'team', sessionId: 'private', botId: 'bot', visible: true, responseRevision: '' },
      true,
    )

    return createElement('div', null, result.pinned)
  }
  const view = await render(createElement(Probe))

  try {
    assert.deepEqual(
      result!.rows.map((row) => [row.key, row.at]),
      [
        ['plugin-plan-sent', Date.parse(sent.createdAt)],
        ['plugin-plan-done', Date.parse(done.createdAt)],
        ['plugin-plan-cancelled', Date.parse(cancelled.createdAt)],
      ],
    )
    const pinned = view.container.querySelectorAll('[data-plugin-plan]')

    assert.deepEqual(
      [...pinned].map((item) => item.getAttribute('data-plugin-plan')),
      ['waiting'],
    )
    assert.equal(view.container.querySelector('[data-plugin-plan-row]'), null)
  } finally {
    await view.close()
  }
})

test('nothing is pinned once every plan was sent, finished or cancelled', async () => {
  snapshot = { ...snapshot, plans: [sent, done, cancelled] }
  let rows = 0
  const Probe = () => {
    const plans = useChannelPluginPlans(
      { teamId: 'team', sessionId: 'private', botId: 'bot', visible: true, responseRevision: '' },
      true,
    )

    rows = plans.rows.length

    return createElement('div', null, plans.pinned)
  }
  const view = await render(createElement(Probe))

  try {
    assert.equal(rows, 3)
    assert.equal(view.container.innerHTML, '<div></div>')
  } finally {
    await view.close()
  }
})

test('a chat that is not an owned Bot chat gets neither rows nor cards', async () => {
  snapshot = { ...snapshot, plans: [waiting, sent] }
  let rows = -1
  const Probe = () => {
    const plans = useChannelPluginPlans(
      { teamId: 'team', sessionId: 'group', botId: 'bot', visible: true, responseRevision: '' },
      false,
    )

    rows = plans.rows.length

    return createElement('div', null, plans.pinned)
  }
  const view = await render(createElement(Probe))

  try {
    assert.equal(rows, 0)
    assert.equal(view.container.innerHTML, '<div></div>')
  } finally {
    await view.close()
  }
})
