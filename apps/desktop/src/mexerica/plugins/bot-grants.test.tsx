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
  ChatIcon: (props: { title: string; faces?: { agent?: { avatar?: string } }[] }) =>
    createElement('i', {
      'data-face': props.title,
      'data-avatar': props.faces?.[0]?.agent?.avatar,
    }),
}))

const { BotGrants } = await import('./ConnectForm')

const LONG = 'Assistente de revisão de pagamentos e conciliação bancária do time financeiro'
const bots = [
  { sessionId: 'bento', title: 'Bento', avatar: 'robot-04', avatarBackground: 'sky' },
  { sessionId: 'lia', title: 'Lia' },
  { sessionId: 'long', title: LONG },
]

async function render(
  grants: Record<string, Grant>,
  disabled = false,
  auto?: Parameters<typeof BotGrants>[0]['auto'],
) {
  const changes: Record<string, Grant>[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(BotGrants, {
        bots,
        grants,
        disabled,
        onChange: (next: Record<string, Grant>) => changes.push(next),
        ...(auto ? { auto } : {}),
      }),
    ),
  )

  return {
    container,
    changes,
    group: (bot: string) =>
      container.querySelector(`[role="radiogroup"][aria-label="Access for ${bot}"]`) as HTMLElement,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}
const radios = (group: HTMLElement) =>
  [...group.querySelectorAll('[role="radio"]')] as HTMLElement[]

test('one line per Bot with its face and name, and every level visible, never a dropdown', async () => {
  const view = await render({})

  try {
    const rows = [...view.container.querySelectorAll('li')]

    assert.equal(rows.length, 3)
    assert.equal(rows[0]!.querySelector('[data-face]')?.getAttribute('data-avatar'), 'robot-04')
    assert.match(rows[0]!.textContent ?? '', /Bento/)
    assert.equal(view.container.querySelector('select, [role="combobox"]'), null)
    for (const bot of ['Bento', 'Lia', LONG]) {
      const group = view.group(bot)

      assert.deepEqual(
        radios(group).map((r) => r.textContent),
        ['No access', 'Status only', 'Send after my confirmation'],
      )
      assert.deepEqual(
        radios(group).map((r) => r.getAttribute('aria-checked')),
        ['true', 'false', 'false'],
        'No access by default',
      )
    }
  } finally {
    await view.close()
  }
})

test('choosing for one Bot changes only that Bot', async () => {
  const view = await render({ lia: 'approve' })

  try {
    await act(() => radios(view.group('Bento'))[1]!.click())
    assert.deepEqual(view.changes.at(-1), { lia: 'approve', bento: 'status' })
    await act(() => radios(view.group('Lia'))[0]!.click())
    assert.deepEqual(view.changes.at(-1), {}, 'No access removes the grant')
  } finally {
    await view.close()
  }
})

test('an existing rule stays selected and can be disabled after compatibility expires', async () => {
  const changes: Record<string, AutoRule>[] = []
  const view = await render({ bento: 'approve', lia: 'approve' }, false, {
    unit: 'credits',
    bots: [],
    rules: { bento: { maxSteps: 2, maxPerDay: 5, spendLimit: 10 } },
    onChange: (rules) => changes.push(rules),
  })

  try {
    const [, , approve, rule] = radios(view.group('Bento'))

    assert.ok(rule)
    assert.equal(rule.textContent, 'Send with limits')
    assert.equal(rule.getAttribute('aria-checked'), 'true')
    assert.equal(radios(view.group('Lia')).length, 3)
    await act(() => approve!.click())
    assert.deepEqual(changes, [{}])
    assert.deepEqual(view.changes, [{ bento: 'approve', lia: 'approve' }])
  } finally {
    await view.close()
  }
})

test('arrow keys move the choice inside one Bot’s selector', async () => {
  const view = await render({})

  try {
    const [none] = radios(view.group('Lia'))

    none!.focus()
    await act(() => {
      none!.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }) as never,
      )
    })
    assert.deepEqual(view.changes.at(-1), { lia: 'status' })
  } finally {
    await view.close()
  }
})

test('a long name stays whole and a busy form cannot change access', async () => {
  const view = await render({}, true)

  try {
    assert.ok(view.container.textContent?.includes(LONG))
    assert.ok(radios(view.group('Bento')).every((r) => r.hasAttribute('data-disabled')))
    await act(() => radios(view.group('Bento'))[2]!.click())
    assert.equal(view.changes.length, 0)
  } finally {
    await view.close()
  }
})
