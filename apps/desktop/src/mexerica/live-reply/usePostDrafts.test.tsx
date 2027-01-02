import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { PostDraftEvent } from '../../../shared/mexerica/post-draft'
import type { AgentPersistedMessage, ChannelAgent } from '../../api'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

let hear: (event: PostDraftEvent) => void = () => {}

const onAgentPostDraft = (listener: typeof hear) => {
  hear = listener
}

Object.assign(dom, { api: { onAgentPostDraft } })
mock.module('../../components/agent/AgentAvatar', () => ({ AgentAvatar: () => null }))

const { ChannelMessages } = await import('../../components/channels/ChannelMessages')
const { usePostDrafts } = await import('./usePostDrafts')
const { setLiveReplyEnabled } = await import('./preference')
const { publishRuntimeStates } = await import('../../lib/agentRuntimeStates')
const { createRoot } = await import('react-dom/client')

const agents = [{ sessionId: 'bot', title: 'Atlas', ownerId: 'me' }] as ChannelAgent[]
const at = { type: 'post-draft', streamId: 's', channelId: 'chat' } as const
const stored = (id: string, text: string) =>
  ({
    id,
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1,
      source: 'agent.thread',
      sender: { type: 'agent', id: 'bot', displayName: 'Atlas' },
      sentAt: new Date().toISOString(),
    },
  }) as unknown as AgentPersistedMessage
let refreshed = 0
const refresh = () => {
  refreshed += 1
}

function Chat({ posts, bot }: { posts: AgentPersistedMessage[]; bot?: string }) {
  const messages = usePostDrafts('chat', bot, posts, posts, agents, refresh)

  return (
    <ChannelMessages
      messages={messages}
      events={[]}
      agents={agents}
      viewerId="me"
      teamId="t"
      onOpenBot={() => {}}
      channelId="chat"
    />
  )
}

async function opened(bot?: string) {
  const host = document.createElement('div')

  document.body.appendChild(host)
  const root = createRoot(host)
  const show = (posts: AgentPersistedMessage[]) =>
    act(async () => root.render(<Chat posts={posts} bot={bot} />))

  await show([])

  return { host, show, close: () => act(async () => root.unmount()) }
}
const say = (event: PostDraftEvent) => act(async () => hear(event))

test('the draft grows out of reach of the screen reader, and its post takes the same row', async () => {
  const { host, show, close } = await opened('bot')

  await say({ ...at, id: 'a', from: 0, text: 'Olá, ' })
  await say({ ...at, id: 'a', from: 5, text: 'tudo bem', whole: true })
  const row = host.querySelector('[inert]')

  assert.ok(row?.textContent.includes('Olá, tudo bem'))
  // Nothing around it reads a change aloud.
  assert.equal(row.closest('[aria-live]:not([aria-live="off"]), [role="log"]'), null)
  assert.equal(row.querySelector('[aria-live]:not([aria-live="off"]), [role="status"]'), null)
  await say({ ...at, id: 'a', end: 'posted' })
  assert.ok(host.textContent.includes('Olá, tudo bem'), 'stays while its post is read')
  await show([stored('p1', 'Olá, tudo bem')])
  assert.equal(host.querySelector('[inert]'), null)
  assert.equal(host.textContent.split('Olá, tudo bem').length, 2, 'once')
  assert.ok(row.isConnected, 'the same row, now the post')
  await close()
})

test('a refused post takes its draft away; one that never shows has the chat read again', async () => {
  const { host, close } = await opened('bot')

  await say({ ...at, id: 'b', from: 0, text: 'recusado', whole: true })
  await say({ ...at, id: 'b', end: 'dropped' })
  assert.ok(!host.textContent.includes('recusado'))
  await say({ ...at, id: 'c', from: 0, text: 'sumido', whole: true })
  await say({ ...at, id: 'c', end: 'posted' })
  assert.equal(refreshed, 0)
  await act(() => new Promise((resolve) => setTimeout(resolve, 1_600)))
  assert.equal(refreshed, 1)
  await say({ ...at, id: 'c', end: 'dropped' })
  await close()
})

test('nothing shows with the switch off, or in a chat whose Bot is someone else’s', async () => {
  const [mine, theirs] = [await opened('bot'), await opened()]

  await say({ ...at, id: 'd', from: 0, text: 'só para mim' })
  assert.ok(mine.host.textContent.includes('só para mim'))
  assert.ok(!theirs.host.textContent.includes('só para mim'))
  await act(async () => setLiveReplyEnabled(false))
  assert.ok(!mine.host.textContent.includes('só para mim'))
  await act(async () => setLiveReplyEnabled(true))
  await say({ ...at, id: 'd', end: 'dropped' })
  await mine.close()
  await theirs.close()
})

test('“Thinking…” closes while the reply grows, still named for a screen reader', async () => {
  const { host, close } = await opened('bot')
  const line = () => host.querySelector('[role="status"]')?.closest('.t-collapse')
  const state = () => [line()?.getAttribute('data-open'), line()?.getAttribute('aria-hidden')]

  await act(async () => publishRuntimeStates([['bot', { state: 'active', channelIds: ['chat'] }]]))
  assert.deepEqual(state(), ['true', 'false'])
  await say({ ...at, id: 'e', from: 0, text: 'Olá' })
  assert.deepEqual(state(), ['false', 'false'])
  await say({ ...at, id: 'e', end: 'dropped' })
  assert.deepEqual(state(), ['true', 'false'], 'work goes on')
  await act(async () => publishRuntimeStates([['bot', { state: 'idle' }]]))
  assert.deepEqual(state(), ['false', 'true'])
  await close()
})
