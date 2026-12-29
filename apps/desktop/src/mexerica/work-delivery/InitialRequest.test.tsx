import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = { window: dom, navigator: dom.navigator }

browser.IS_REACT_ACT_ENVIRONMENT = true
for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const reads: unknown[] = []
let startAvailable = false
const text = 'Draw a graph. '.repeat(45) + 'Keep the full line at the very end.'

mock.module('../../api', () => ({
  isNetworkError: () => false,
  api: {
    agentGetConversation: async (sessionId: string, teamId: string) => ({
      sessionId,
      teamId,
      isOwner: true,
      owner: { id: 'owner' },
      firstMessage: 'Wrong preview',
    }),
    agentGetConversationMessages: async (sessionId: string, page: unknown, teamId: string) => {
      reads.push([sessionId, page, teamId])

      return {
        firstIndex: 0,
        messages: startAvailable
          ? [
              {
                id: 'first',
                role: 'user',
                metadata: { version: 1, source: 'nuphos', sender: { id: 'owner', type: 'user' } },
                parts: [{ type: 'text', text }],
              },
            ]
          : [],
      }
    },
  },
}))

const { InitialRequest } = await import('./InitialRequest')
const { createRoot } = await import('react-dom/client')

test('opens the absolute beginning on demand, retries missing history and closes with Escape', async () => {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
  const settle = async (expected: string) => {
    for (let i = 0; i < 25 && !document.body.textContent?.includes(expected); i += 1)
      await act(async () => new Promise((resolve) => setTimeout(resolve, 15)))
    assert.match(document.body.textContent ?? '', new RegExp(expected))
  }

  try {
    await act(async () =>
      root.render(<InitialRequest sessionId="work" teamId="team" userId="owner" />),
    )
    assert.deepEqual(reads, [])
    const trigger = host.querySelector('button')!

    trigger.focus()
    await act(async () => trigger.click())
    await settle('Initial request unavailable')
    startAvailable = true
    const retry = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Try again',
    )!

    await act(async () => retry.click())
    await settle('Keep the full line at the very end.')
    assert.equal(reads.length, 2)
    assert.deepEqual(reads[0], ['work', { before: 1, limit: 1 }, 'team'])
    assert.doesNotMatch(document.body.textContent ?? '', /Wrong preview/)
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
    })
    assert.equal(document.activeElement, trigger)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    await dom.happyDOM.close()
  }
})
