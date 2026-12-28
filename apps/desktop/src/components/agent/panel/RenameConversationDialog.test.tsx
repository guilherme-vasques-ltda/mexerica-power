// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

// React reads the DOM it runs in once, on import: its change events need the window first.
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
const { receiveAgentAvatars } = await import('../../../lib/agentAvatarChoices')
const { RenameConversationDialog } = await import('./ConversationTitleEditor')

test('renaming a Bot opens its editor in Settings, once, and leaves nothing open here', async () => {
  receiveAgentAvatars([{ sessionId: 'bot-1', avatar: '07-ada' }], Date.now())
  const asked: unknown[] = []

  dom.addEventListener('mexerica:open-settings', (event) =>
    asked.push((event as unknown as CustomEvent).detail),
  )
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  let closed = 0
  const render = () =>
    act(async () =>
      root.render(
        createElement(RenameConversationDialog, {
          sessionId: 'bot-1',
          teamId: 'team-1',
          title: 'Pip',
          onClose: () => {
            closed++
          },
        }),
      ),
    )

  await render()
  await render()
  assert.deepEqual(asked, ['bots.list#general/bot-1'])
  assert.equal(closed, 1)
  assert.equal(container.textContent, '')
  await act(() => root.unmount())
})
