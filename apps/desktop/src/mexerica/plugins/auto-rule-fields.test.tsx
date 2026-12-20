// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AutoRule, Grant } from './contract'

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

mock.module('../../components/channels/channelParts', () => ({
  ChatIcon: () => createElement('i'),
}))

const { BotGrants } = await import('./ConnectForm')
const bots = [
  { sessionId: 'bento', title: 'Bento' },
  { sessionId: 'lia', title: 'Lia' },
]

async function render(
  grants: Record<string, Grant>,
  auto?: { unit: 'acu' | 'credits'; acuLimit?: number; rules: Record<string, AutoRule> },
) {
  const changes: Record<string, AutoRule>[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(BotGrants, {
        bots,
        grants,
        disabled: false,
        onChange: () => {},
        ...(auto
          ? { auto: { ...auto, onChange: (next: Record<string, AutoRule>) => changes.push(next) } }
          : {}),
      }),
    ),
  )

  return {
    container,
    changes,
    toggle: (bot: string) =>
      container.querySelector(
        `[role="switch"][aria-label="Send without my confirmation for ${bot}"]`,
      ) as HTMLElement | null,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('without the server’s rule, nothing new shows', async () => {
  const view = await render({ bento: 'approve' })

  try {
    assert.equal(view.toggle('Bento'), null)
  } finally {
    await view.close()
  }
})

test('only a Bot that may send gets the switch, and turning it on starts a rule', async () => {
  const view = await render({ bento: 'approve', lia: 'status' }, { unit: 'credits', rules: {} })

  try {
    assert.ok(view.toggle('Bento'))
    assert.equal(view.toggle('Lia'), null)
    await act(() => view.toggle('Bento')!.click())
    assert.deepEqual(view.changes.at(-1), { bento: { maxSteps: 3, maxPerDay: 10 } })
  } finally {
    await view.close()
  }
})

test('a credits rule asks for its cap and says the send limit', async () => {
  const view = await render(
    { bento: 'approve' },
    { unit: 'credits', rules: { bento: { maxSteps: 3, maxPerDay: 10 } } },
  )

  try {
    const text = view.container.textContent ?? ''

    assert.match(text, /Send limit per day/)
    assert.match(text, /Credit cap per task/)
    assert.match(text, /Fill in every limit to save/)
    await act(() => view.toggle('Bento')!.click())
    assert.deepEqual(view.changes.at(-1), {}, 'turning it off removes the rule')
  } finally {
    await view.close()
  }
})

test('Devin without an ACU limit cannot turn it on; with one, the limit is the cap', async () => {
  const blocked = await render({ bento: 'approve' }, { unit: 'acu', rules: {} })

  try {
    assert.ok(blocked.toggle('Bento')!.hasAttribute('disabled'))
    assert.match(blocked.container.textContent ?? '', /Needs an ACU limit/)
  } finally {
    await blocked.close()
  }
  const capped = await render(
    { bento: 'approve' },
    { unit: 'acu', acuLimit: 4, rules: { bento: { maxSteps: 1, maxPerDay: 2 } } },
  )

  try {
    const text = capped.container.textContent ?? ''

    assert.match(text, /stops at 4 ACU/)
    assert.doesNotMatch(text, /Credit cap/)
  } finally {
    await capped.close()
  }
})
