// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ReactNode } from 'react'

const owner = { id: 'me', name: 'Me', email: '', isOwner: true }
const next = { id: 'a', name: 'Ana', email: '', isOwner: false }
const last = { id: 'b', name: 'Ben', email: '', isOwner: false }
let current = [owner, next, last]
let leaves = 0

mock.module('../../components/ui/toast', () => ({ toast: { apiError: () => {} } }))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'me' }) }))
mock.module('../../api', () => ({
  api: { agentGetConversationParticipants: async () => ({ participants: current }) },
}))
mock.module('../../components/agent/channelPeople', () => ({
  leaveSession: async () => {
    leaves++
  },
}))
mock.module('../../components/Modal', () => ({
  Modal: ({ children }: { children: ReactNode }) => children,
}))
const { leavingGroup } = await import('./leavingGroup')
const { LeaveChatConfirm } = await import('./LeaveChatConfirm')

test('an owner leaves the chat to the first remaining person, archives it if only Bots stay; a member just leaves', () => {
  assert.match(leavingGroup([owner, next, last], 'me'), /^Ana will own/)
  assert.match(leavingGroup([owner, { ...next, agent: {} }], 'me'), /archive/)
  assert.match(leavingGroup([owner, next, last], 'a'), /^You will leave/)
})

test('cancel sends nothing and a new successor has to be confirmed again', async () => {
  const dom = new Window()

  Object.assign(globalThis, {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  let closed = 0
  const mount = () =>
    act(async () =>
      root.render(
        <LeaveChatConfirm teamId="team" chat="chat" viewerId="me" close={() => closed++} />,
      ),
    )
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
  const click = (i: number) => act(async () => container.querySelectorAll('button')[i].click())

  try {
    await mount()
    await settle()
    assert.match(container.textContent, /Ana will own/)
    await click(0)
    assert.equal(closed, 1)
    assert.equal(leaves, 0)
    await act(async () => root.render(null))
    await mount()
    await settle()
    current = [owner, last]
    await click(1)
    await settle()
    assert.match(container.textContent, /Ben will own/)
    assert.equal(leaves, 0)
    await click(1)
    assert.equal(leaves, 1)
  } finally {
    await act(() => root.unmount())
    await dom.happyDOM.close()
  }
})
