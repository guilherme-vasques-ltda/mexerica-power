// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

mock.module('../agent/AgentAvatar', () => ({
  AgentAvatar: ({ size }: { size: number }) =>
    createElement('span', { 'data-avatar-size': String(size) }),
}))

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { BotDetailsCard } = await import('./BotDetailsCard')

type Props = Parameters<typeof BotDetailsCard>[0]

async function render(props: Partial<Props>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(BotDetailsCard, {
        teamId: 'team',
        bot: 'bot',
        title: 'Scout',
        agent: { provider: 'claude-code' },
        owned: true,
        canOpenDesktop: false,
        ...props,
      }),
    )
  })

  return {
    container,
    button: (name: string) =>
      [...container.querySelectorAll('button')].find(
        (button) => button.getAttribute('aria-label') === name || button.textContent === name,
      ),
    unmount: () => act(() => root.unmount()),
  }
}

test("the card shows the Bot's face and name, with Edit Bot for its owner", async () => {
  const asked: unknown[] = []

  dom.addEventListener('mexerica:open-settings', (event) =>
    asked.push((event as unknown as CustomEvent).detail),
  )
  const card = await render({ onOpenTask: () => null, canOpenDesktop: true })

  assert.ok(card.container.querySelector('[data-avatar-size="56"]'))
  assert.match(card.container.textContent, /Scout/)
  // Where it runs is Bot details' Runtime section, not a line under the name.
  assert.doesNotMatch(card.container.textContent, /Claude Code/)
  assert.ok(card.button('Job'))
  assert.ok(card.button('Desktop'))
  const edit = card.button('Edit Agent')

  assert.ok(edit)
  await act(async () => edit.click())
  // The one editor, in Settings, on this same Bot; where it runs is there too.
  assert.deepEqual(asked, ['bots.list#general/bot'])
  const instructions = card.button('Instructions')

  assert.ok(instructions)
  await act(async () => instructions.click())
  assert.deepEqual(asked, ['bots.list#general/bot', 'bots.list#instructions/bot'])
  await card.unmount()
})

test("a teammate's Bot has no Edit Bot, and no Task or Desktop it may not open", async () => {
  const card = await render({
    owned: false,
    agent: { presence: { state: 'offline', reason: 'computer_offline' } },
  })

  assert.match(card.container.textContent, /Offline/)
  assert.equal(card.button('Instructions'), undefined)

  assert.equal(card.button('Edit Agent'), undefined)
  assert.equal(card.button('Job'), undefined)
  assert.equal(card.button('Desktop'), undefined)
  await card.unmount()
})

test('while the chat loads, the card holds its place without a name', async () => {
  const card = await render({ title: '', loading: true })

  assert.ok(card.container.querySelector('[aria-busy="true"]'))
  assert.equal(card.button('Edit Agent'), undefined)
  await card.unmount()
})

test('the card closes the details it leads, for owners and teammates alike', async () => {
  let closed = 0
  const card = await render({ owned: false, onClose: () => closed++ })
  const close = card.button('Close')

  assert.ok(close)
  await act(async () => close.click())
  assert.equal(closed, 1)
  await card.unmount()
})
