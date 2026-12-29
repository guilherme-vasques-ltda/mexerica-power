import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentPersistedMessage, AgentTimelineEvent, ChannelAgent } from '../../api'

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

mock.module('../../components/agent/AgentAvatar', () => ({ AgentAvatar: () => null }))

const { ChannelMessages } = await import('../../components/channels/ChannelMessages')
const { createRoot } = await import('react-dom/client')

type Speaker = { type: 'user' | 'agent' | 'system'; id: string; name: string; guest?: unknown }

const mei: Speaker = { type: 'user', id: 'u1', name: 'Mei' }
const analyst: Speaker = { type: 'agent', id: 'analyst', name: 'Analyst' }
const store: Speaker = { type: 'agent', id: 'store', name: 'Store Assistant', guest: true }
const legal: Speaker = { type: 'agent', id: 'legal', name: 'Legal', guest: true }
const record: Speaker = { type: 'system', id: 'nuphos:decision', name: 'Mexerica' }
const source = { user: 'nuphos', agent: 'agent.thread', system: 'agent.resource' }

const post = ({ type, id, name, guest }: Speaker, index: number) => {
  const at = new Date(Date.UTC(2026, 11, 21, 12, 0, index)).toISOString()

  return {
    id: `m${String(index)}`,
    role: 'user',
    parts: [{ type: 'text', text: `Post ${String(index)}` }],
    createdAt: at,
    metadata: {
      version: 1,
      sender: { type, id, displayName: name },
      source: source[type],
      sentAt: at,
      ...(type === 'agent' ? { sourceSessionId: id } : {}),
      ...(guest === undefined ? {} : { guest }),
    },
  } as unknown as AgentPersistedMessage
}

function draw(speakers: Speaker[], events: AgentTimelineEvent[] = []) {
  const host = document.createElement('div')

  document.body.appendChild(host)
  const root = createRoot(host)

  act(() =>
    root.render(
      <ChannelMessages
        messages={speakers.map(post)}
        events={events}
        agents={[{ sessionId: 'store', title: 'Store Assistant' } as ChannelAgent]}
        viewerId="u1"
        teamId="t"
        onOpenBot={() => {}}
        channelId="c"
      />,
    ),
  )
  const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)]

  return {
    badges: all('[data-guest-badge]'),
    lines: all('[data-passed-turn]').map((line) => line.textContent),
    host,
    close: () => {
      act(() => root.unmount())
      host.remove()
    },
  }
}

test('Bots that are no guests show neither the label nor the line', () => {
  const chat = draw([mei, analyst, { ...store, guest: undefined }, mei])

  assert.equal(chat.badges.length, 0)
  assert.deepEqual(chat.lines, [])
  chat.close()
})

test('a guest Bot is labelled beside its name, and the label says why to the keyboard too', () => {
  const chat = draw([mei, store])
  const [badge] = chat.badges

  assert.equal(chat.badges.length, 1)
  assert.equal(badge?.textContent, 'Guest in this chat')
  assert.match(badge?.parentElement?.textContent ?? '', /^Store Assistant/)
  assert.match(badge?.getAttribute('aria-description') ?? '', /only reply and react/)
  assert.equal(badge?.tabIndex, 0)
  chat.close()
})

test('the line shows once as a guest takes over from another Bot, above its first post', () => {
  const chat = draw([mei, analyst, analyst, store, store, store])

  assert.deepEqual(chat.lines, ['Analyst passed the turn'])
  assert.equal(chat.badges.length, 1)
  const text = chat.host.textContent

  assert.ok(text.indexOf('Post 2') < text.indexOf('Analyst passed the turn'))
  assert.ok(text.indexOf('Analyst passed the turn') < text.indexOf('Post 3'))
  chat.close()
})

test('a person speaking in between leaves no line', () => {
  const chat = draw([analyst, mei, store])

  assert.deepEqual(chat.lines, [])
  assert.equal(chat.badges.length, 1)
  chat.close()
})

test('a record the chat keeps is nobody’s turn, and one guest may pass it to another', () => {
  const chat = draw([analyst, record, store, legal, analyst])

  assert.deepEqual(chat.lines, ['Analyst passed the turn', 'Store Assistant passed the turn'])
  assert.equal(chat.badges.length, 2)
  chat.close()
})

test('only the exact mark on a Bot’s post counts', () => {
  const chat = draw([analyst, { ...store, guest: 'true' }, { ...mei, id: 'u2', guest: true }])

  assert.equal(chat.badges.length, 0)
  assert.deepEqual(chat.lines, [])
  chat.close()
})

test('a guest Bot that could not reply says why in the chat, and only a guest does', () => {
  const failed = (extra: object) =>
    ({
      kind: 'agent_reply_failed',
      at: new Date(Date.UTC(2026, 11, 21, 12, 0, 5)).toISOString(),
      text: 'A Bot could not reply.',
      ...extra,
    }) as AgentTimelineEvent
  const chat = draw(
    [mei],
    [
      failed({ agentId: 'store', guest: true, reason: 'opencode_config' }),
      failed({ agentId: 'legal', guest: true, reason: 'a code from a newer server' }),
      failed({ agentId: 'analyst', reason: 'offline' }),
    ],
  )
  const lines = [...chat.host.querySelectorAll('[data-guest-failure]')].map(
    (line) => line.textContent,
  )

  assert.deepEqual(lines, [
    "Store Assistant · The app on the Agent's computer is too old for this Agent to reply. Update the app on that computer.",
    'The message could not be answered. Try again.',
  ])
  chat.close()
})
