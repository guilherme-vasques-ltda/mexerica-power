import assert from 'node:assert/strict'

import { jest, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentConversation } from '../../api/agent-types'

const asked: unknown[] = []

mock.module('../../api', () => ({
  api: {
    agentListConversations: async (teamId: string, options: object) =>
      void asked.push({ teamId, ...options }),
  },
}))

const { followPace, leavePace, listPollMs } = await import('./listPace')
const { useAtDesk } = await import('./useAtDesk')

test('a window in use says so while its list rests, and only then', async () => {
  const dom = new Window()
  let focused = true

  Object.defineProperty(dom.document, 'hasFocus', { value: () => focused })
  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const Probe = () => {
    useAtDesk('team')

    return null
  }

  jest.useFakeTimers()
  try {
    await act(async () => root.render(createElement(Probe)))
    jest.advanceTimersByTime(20_000)
    assert.equal(asked.length, 0, 'the list itself says it while it is read often')

    followPace('team', 0)
    listPollMs('team', [{ activityPushed: true } as AgentConversation], 60_000)
    jest.advanceTimersByTime(1_000)
    assert.deepEqual(asked, [
      {
        teamId: 'team',
        scope: 'mine',
        archived: 'exclude',
        limit: 1,
        desktopFocused: true,
        focusOnly: true,
      },
    ])

    focused = false
    jest.advanceTimersByTime(20_000)
    assert.equal(asked.length, 1)
    focused = true
    dom.dispatchEvent(new dom.Event('focus'))
    assert.equal(asked.length, 2, 'back at the window, without waiting')
  } finally {
    await act(async () => root.unmount())
    jest.useRealTimers()
    leavePace('team')
  }
})
