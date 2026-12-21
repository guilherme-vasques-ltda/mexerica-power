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
  const access: Record<string, Grant>[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(BotGrants, {
        bots,
        grants,
        disabled: false,
        onChange: (next: Record<string, Grant>) => access.push(next),
        ...(auto
          ? {
              auto: {
                ...auto,
                bots: bots.map((bot) => bot.sessionId),
                onChange: (next: Record<string, AutoRule>) => changes.push(next),
              },
            }
          : {}),
      }),
    ),
  )
  const choice = (bot: string, label: string) =>
    ([
      ...container.querySelectorAll(
        `[role="radiogroup"][aria-label="Access for ${bot}"] [role="radio"]`,
      ),
    ].find((radio) => radio.textContent === label) ?? null) as HTMLElement | null

  return {
    container,
    changes,
    access,
    choice,
    limits: (bot: string) => choice(bot, 'Send with limits'),
    selected: (bot: string) =>
      [
        ...container.querySelectorAll(
          `[role="radiogroup"][aria-label="Access for ${bot}"] [role="radio"][aria-checked="true"]`,
        ),
      ].map((radio) => radio.textContent),
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('without the server’s rule, nothing new shows', async () => {
  const view = await render({ bento: 'approve' })

  try {
    assert.equal(view.limits('Bento'), null)
    assert.ok(view.choice('Bento', 'Send after my confirmation'))
  } finally {
    await view.close()
  }
})

test('“Send with limits” is an access choice; picking it gives send access and starts a rule', async () => {
  const view = await render({ bento: 'approve', lia: 'status' }, { unit: 'credits', rules: {} })

  try {
    assert.deepEqual(view.selected('Bento'), ['Send after my confirmation'])
    await act(() => view.limits('Bento')!.click())
    assert.deepEqual(view.changes.at(-1), { bento: { maxSteps: 3, maxPerDay: 10 } })
    await act(() => view.limits('Lia')!.click())
    assert.equal(view.access.at(-1)?.lia, 'approve', 'the rule comes with send access')
    assert.deepEqual(view.changes.at(-1), { lia: { maxSteps: 3, maxPerDay: 10 } })
  } finally {
    await view.close()
  }
})

test('with the rule on, the access says “Send with limits”, never “after my confirmation”', async () => {
  const view = await render(
    { bento: 'approve' },
    { unit: 'credits', rules: { bento: { maxSteps: 3, maxPerDay: 10 } } },
  )

  try {
    const text = view.container.textContent ?? ''

    assert.deepEqual(view.selected('Bento'), ['Send with limits'])
    assert.match(text, /Send limit per day/)
    assert.match(text, /Credit cap per task/)
    assert.match(text, /Fill in every limit to save/)
    assert.match(
      text,
      /reads the spending every few seconds, so a task can go a little past the cap/,
    )
    await act(() => view.choice('Bento', 'Send after my confirmation')!.click())
    assert.deepEqual(view.changes.at(-1), {}, 'asking for confirmation again removes the rule')
    assert.equal(view.access.at(-1)?.bento, 'approve')
  } finally {
    await view.close()
  }
})

test('Devin without an ACU limit cannot turn it on; with one, the limit is the cap', async () => {
  const blocked = await render({ bento: 'approve' }, { unit: 'acu', rules: {} })

  try {
    assert.ok(blocked.limits('Bento')!.hasAttribute('data-disabled'))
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

    assert.deepEqual(capped.selected('Bento'), ['Send with limits'])
    assert.match(text, /stops at 4 ACU/)
    assert.doesNotMatch(text, /Credit cap/)
    assert.doesNotMatch(text, /every few seconds/, 'Devin holds the limit itself')
  } finally {
    await capped.close()
  }
})
