import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { Pickable } from '../../components/agent/PersonFace'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../components/agent/TeammatePicker', () => ({ TeammatePicker: () => null }))
mock.module('../../components/channels/channelShared', () => ({ ownAgents: () => [] }))

const { InviteSection } = await import('../../components/agent/InviteSection')
const { PublicBotField } = await import('../../components/agent/PublicBotField')
const { teammateBots } = await import('../../components/agent/channelPeople')
const { createRoot } = await import('react-dom/client')

function draw(node: React.ReactNode) {
  const host = document.createElement('div')

  document.body.appendChild(host)
  const root = createRoot(host)

  act(() => root.render(node))

  return { host, done: () => act(() => root.unmount()) }
}

const [theirs] = teammateBots(
  [
    {
      id: 'mate',
      name: 'Tom',
      email: 'tom@example.com',
      avatarURL: '',
      bots: [
        { sessionId: 'theirs', name: 'Release Bot', avatar: '07-ada', public: true },
        { sessionId: 'private', name: 'Hidden', avatar: '07-ada', public: false },
      ],
    },
  ],
  'me',
  [],
) as [Pickable]
const mine: Pickable = { id: 'mine', name: 'My Bot', email: '', agent: {} }

const invite = (picked: Pickable[]) =>
  draw(
    <InviteSection
      members={[]}
      invitable={[]}
      picked={picked}
      onToggle={() => {}}
      chat
      pending={null}
      onInvite={() => {}}
    />,
  )

test('picking a teammate’s Bot says, before the add button, that its owner can read the chat', () => {
  const { host, done } = invite([mine, theirs])
  const notice = host.querySelector('[data-guest-notice]')

  assert.match(
    notice?.textContent ?? '',
    /owner can read what is posted in this chat while the Agent is in it/,
  )
  assert.match(notice?.textContent ?? '', /only replies and reacts/)
  assert.ok(
    notice!.compareDocumentPosition(host.querySelector('button')!) &
      dom.Node.DOCUMENT_POSITION_FOLLOWING,
  )
  done()
})

test('your own Bot, or nobody picked, shows no notice', () => {
  for (const picked of [[], [mine]]) {
    const { host, done } = invite(picked)

    assert.equal(host.querySelector('[data-guest-notice]'), null)
    done()
  }
})

test('making a Bot public says what teammates get, and what its owner reads', () => {
  const { host, done } = draw(<PublicBotField checked={false} onChange={() => {}} />)
  const text = host.textContent ?? ''

  assert.match(text, /without your accounts, files or tools/)
  assert.match(text, /You can read what is posted in those chats/)
  assert.doesNotMatch(text, /with your access/)
  done()
})
