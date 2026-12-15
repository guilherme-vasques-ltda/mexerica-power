// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Destination, Plan, PluginOp } from './contract'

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

mock.module('../../components/ui/select', () => ({
  AppSelect: (props: { ariaLabel: string; value: string; id?: string }) =>
    createElement('select', {
      id: props.id,
      'aria-label': props.ariaLabel,
      value: props.value,
      readOnly: true,
    }),
}))
const { PluginPlanCard } = await import('./PlanCard')
const { PluginPlanRow } = await import('./PlanRow')

const destinations: Destination[] = [
  {
    id: 'devin',
    name: 'Checkout',
    target: { provider: 'devin', project: 'org/repo' },
    detail: 'Pomar',
    grants: { bot: 'approve' },
    actions: ['followUp', 'stop'],
  },
  {
    id: 'read',
    name: 'Checkout',
    target: { provider: 'capy', project: 'p' },
    detail: 'Read only',
    grants: { bot: 'status' },
    actions: [],
  },
]
const draft: Plan = {
  id: 'plan',
  revision: 'r1',
  sessionId: 'private',
  botId: 'bot',
  project: 'Checkout',
  state: 'draft',
  createdAt: '2026-12-13',
  steps: [
    {
      destination: 'devin',
      prompt: 'Fix duplicated orders',
      result: false,
      status: 'draft',
      label: 'Devin',
    },
  ],
}
const sent: Plan = {
  ...draft,
  state: 'active',
  steps: [
    {
      ...draft.steps[0]!,
      status: 'running',
      remote: { id: 'devin-01LONGSESSIONIDENTIFIER', status: 'running' },
    },
  ],
}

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
const button = (container: ReturnType<typeof dom.document.createElement>, label: string) =>
  [...container.querySelectorAll('button')].find((item) => item.textContent === label)!

test('a draft says nothing was sent yet; a sent plan does not', async () => {
  const preview = await render(
    createElement(PluginPlanCard, {
      plan: draft,
      destinations,
      busy: false,
      onOperation: async () => {},
    }),
  )

  try {
    assert.match(preview.container.textContent ?? '', /Preview: nothing was sent/)
  } finally {
    await preview.close()
  }
  const active = await render(
    createElement(PluginPlanCard, {
      plan: sent,
      destinations,
      busy: false,
      onOperation: async () => {},
    }),
  )

  try {
    assert.doesNotMatch(active.container.textContent ?? '', /nothing was sent/)
  } finally {
    await active.close()
  }
})

test('a step without an authorized receiver says so beside its field, and confirm says why it waits', async () => {
  const plan: Plan = { ...draft, steps: [{ ...draft.steps[0]!, destination: 'read' }] }
  const view = await render(
    createElement(PluginPlanCard, { plan, destinations, busy: false, onOperation: async () => {} }),
  )

  try {
    const field = view.container.querySelector('[role="group"][aria-describedby]')!
    const help = dom.document.getElementById(field.getAttribute('aria-describedby') ?? '')

    assert.equal(help?.textContent, 'Choose who will receive this task')
    assert.ok(field.contains(view.container.querySelector('select')))
    const confirm = button(view.container, 'Confirm plan and send')

    assert.equal(confirm.disabled, true)
    const reason = dom.document.getElementById(confirm.getAttribute('aria-describedby') ?? '')

    assert.match(reason?.textContent ?? '', /choose an authorized destination/)
  } finally {
    await view.close()
  }
})

test('an authorized step shows no warning beside its field', async () => {
  const view = await render(
    createElement(PluginPlanCard, {
      plan: draft,
      destinations,
      busy: false,
      onOperation: async () => {},
    }),
  )

  try {
    assert.doesNotMatch(view.container.textContent ?? '', /Choose who will receive this task/)
    assert.equal(
      button(view.container, 'Confirm plan and send').hasAttribute('aria-describedby'),
      false,
    )
  } finally {
    await view.close()
  }
})

test('a double click or a repeated Enter sends the plan once', async () => {
  const calls: PluginOp[] = []
  let finish = () => {}
  const view = await render(
    createElement(PluginPlanCard, {
      plan: draft,
      destinations,
      busy: false,
      onOperation: (op) => {
        calls.push(op)

        return new Promise<void>((resolve) => {
          finish = resolve
        })
      },
    }),
  )

  try {
    const confirm = button(view.container, 'Confirm plan and send')

    await act(() => {
      confirm.click()
      confirm.click()
      confirm.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as never,
      )
      confirm.click()
    })
    assert.deepEqual(calls, [{ kind: 'confirm', id: 'plan', revision: 'r1' }])
    await act(async () => {
      finish()
      await Promise.resolve()
    })
    await act(() => button(view.container, 'Confirm plan and send').click())
    assert.equal(calls.length, 2, 'a new click after the answer is allowed')
  } finally {
    await view.close()
  }
})

test('an opened row has one title, and long identifiers stay under Details', async () => {
  const view = await render(
    createElement(PluginPlanRow, {
      plan: sent,
      destinations,
      busy: false,
      onOperation: async () => {},
    }),
  )

  try {
    await act(() => view.container.querySelector('button')!.click())
    const card = view.container.querySelector('article')!

    assert.equal(card.querySelector('h3'), null)
    const details = card.querySelector('details')!

    assert.ok(details)
    assert.match(details.textContent ?? '', /devin-01LONGSESSIONIDENTIFIER/)
    assert.match(details.querySelector('summary')?.textContent ?? '', /Details/)
  } finally {
    await view.close()
  }
})

test('sent, finished and cancelled plans stay one collapsed line', async () => {
  for (const state of ['active', 'closed', 'cancelled'] as const) {
    const view = await render(
      createElement(PluginPlanRow, {
        plan: { ...sent, state },
        destinations,
        busy: false,
        onOperation: async () => {},
      }),
    )

    try {
      assert.equal(view.container.querySelector('button')?.getAttribute('aria-expanded'), 'false')
      assert.equal(view.container.querySelector('article'), null)
    } finally {
      await view.close()
    }
  }
})
