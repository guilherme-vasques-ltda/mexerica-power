// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { jest, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { ChannelAgent } from '../../api'
import type { RuntimeExecution } from '../../lib/runtimeExecution'

const states = new Map<string, RuntimeExecution>()
const noop = () => {}

// The shimmering line is the agent panel's, whose module graph reads this store
// as well; the whole of it stands in so the chat view renders on its own.
mock.module('../../lib/agentRuntimeStates', () => ({
  useAgentRuntimeStates: () => states,
  getRuntimeStates: () => states,
  runtimeStateOf: (id: string) => states.get(id),
  publishRuntimeStates: noop,
  subscribeRuntimeStates: () => noop,
}))
const avatars: { looping?: boolean }[] = []

mock.module('../agent/AgentAvatar', () => ({
  AgentAvatar: (props: { looping?: boolean }) => {
    avatars.push(props)

    return null
  },
}))
// The line cross-fades a step into the next, which leaves the words a frame
// behind; read straight through, a render says what it says.
mock.module('../../hooks/useTextSwap', () => ({
  useTextSwap: (text: string) => ({ ref: { current: null }, text }),
}))
const { Typing } = await import('./ChannelTyping')
const agents = [{ sessionId: 'bot', title: 'Atlas' }] as ChannelAgent[]
const render = () => renderToStaticMarkup(createElement(Typing, { agents, channelId: 'chat' }))
const times = (said: string, part: string) => said.split(part).length - 1
const running = (extra: Partial<RuntimeExecution> = {}): RuntimeExecution => ({
  state: 'active',
  channelIds: ['chat'],
  tools: [
    {
      id: 'c',
      status: 'in_progress',
      title: 'mcp__nuphos-tools__channel_post',
      description: 'Checking how the Bot list is filtered',
    },
  ],
  ...extra,
})

test('a chat shows the agent typing only for the turn that answers it', () => {
  // A turn a Trigger or another channel woke says nothing here, not even that it runs.
  states.set('bot', { state: 'active', phase: 'running', channelIds: [] })
  assert.ok(!render().includes('data-open="true"'))
  states.set('bot', { state: 'active', channelIds: ['elsewhere'] })
  assert.ok(!render().includes('data-open="true"'))
  states.set('bot', { state: 'active', channelIds: ['chat'] })
  assert.ok(render().includes('data-open="true"'))
})

test('the thinking line waits 550 ms before opening, but never delays closing', () => {
  states.set('bot', running())
  assert.equal(times(render(), 'transition-delay:550ms'), 2)
  states.delete('bot')
  assert.equal(times(render(), 'transition-delay:0ms'), 2)
})

test('the words of a turn answering elsewhere stay out of this chat', () => {
  states.set('bot', running({ channelIds: ['elsewhere'] }))
  const said = render()

  assert.ok(!said.includes('data-open="true"'))
  assert.ok(!said.includes('Checking how the Bot list is filtered'))
})

test("a described step is said in the chat, in the agent's own words", () => {
  states.set('bot', running())
  const said = render()

  // The words themselves, on the shimmering line: no dots, no bubble, no hover.
  assert.ok(said.includes('Checking how the Bot list is filtered'))
  assert.ok(said.includes('codex-shimmer-text'))
  assert.ok(!said.includes('t-typing-dot'))
  assert.ok(!said.includes('title='))
  // A tool that said nothing keeps its name out of the chat; until the agent
  // says what it is at, the line says it is thinking.
  states.set('bot', running({ tools: [{ id: 'c', status: 'in_progress', title: 'Terminal' }] }))
  const plain = render()

  assert.ok(!plain.includes('Terminal'))
  assert.ok(plain.includes('Thinking…'))
})

test('a turn held on a question says nothing in the chat', () => {
  // The card it put in the chat answers it, and the call it holds is not work:
  // `pending` reads as running, so without this the held tool's words shimmer.
  states.set('bot', running())
  assert.ok(render().includes('Checking how the Bot list is filtered'))
  states.set(
    'bot',
    running({
      tools: [
        {
          id: 'c',
          status: 'pending',
          title: 'Bash',
          description: 'Removing the stale release tags',
        },
      ],
      requests: [{ waitId: 'w', kind: 'agent-permission', ref: 'c', createdAt: 1 }],
    }),
  )
  const said = render()

  assert.ok(!said.includes('data-open="true"'))
  assert.ok(!said.includes('Removing the stale release tags'))
  // The words it held before are gone with the line, not kept for the next turn.
  assert.ok(!said.includes('Checking how the Bot list is filtered'))
})

test('a crowd at work is one line that names it, not a line each', () => {
  const crew = ['Jack', 'Jesse', 'Lily', 'Noor', 'Pedro', 'Rae'].map(
    (title, index) => ({ sessionId: `bot-${String(index)}`, title }) as ChannelAgent,
  )
  const working = (count: number) => {
    states.clear()
    for (const agent of crew.slice(0, count)) states.set(agent.sessionId, running())

    return renderToStaticMarkup(createElement(Typing, { agents: crew, channelId: 'chat' }))
  }

  // One at work keeps the line it had: its face, and the step in its own words.
  const alone = working(1)

  assert.equal(times(alone, 'role="status"'), 1)
  assert.ok(alone.includes('Checking how the Bot list is filtered'))
  // Two: still one line. It names them both — one step cannot speak for two.
  const pair = working(2)

  assert.equal(times(pair, 'role="status"'), 1)
  assert.ok(pair.includes('Jack and Jesse are working…'))
  assert.ok(!pair.includes('Checking how the Bot list is filtered'))
  assert.equal(times(pair, 'data-chat-face'), 2)
  // Six: one line again, the rest counted, and the faces capped at the cluster's three.
  const six = working(6)

  assert.equal(times(six, 'role="status"'), 1)
  assert.ok(six.includes('Jack, Jesse and 4 others are working…'))
  assert.equal(times(six, 'data-chat-face'), 3)
  // One of them stops: the line counts down rather than splitting into five.
  assert.ok(working(5).includes('Jack, Jesse and 3 others are working…'))
  assert.ok(working(3).includes('Jack, Jesse and 1 other are working…'))
  // Down to one, the line says what that one is doing again.
  assert.ok(working(1).includes('Checking how the Bot list is filtered'))
})

test('words a crowd said are not kept for the one Bot left working', async () => {
  // Held words belong to whoever said them, and that only shows across renders:
  // `renderToStaticMarkup` starts from empty state every call, so this one mounts
  // a root and renders into it twice.
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const pair = [
    { sessionId: 'jack', title: 'Jack' },
    { sessionId: 'jesse', title: 'Jesse' },
  ] as ChannelAgent[]
  const show = () =>
    act(() => root.render(createElement(Typing, { agents: pair, channelId: 'chat' })))

  try {
    states.clear()
    states.set('jack', running())
    states.set('jesse', running())
    await show()
    assert.ok(container.innerHTML.includes('Jack and Jesse are working…'))
    // Jesse stops, and Jack's own call describes nothing. A sentence about the two
    // of them is not his to go on saying beside his face alone.
    states.delete('jesse')
    states.set('jack', running({ tools: [{ id: 'c', status: 'in_progress', title: 'Terminal' }] }))
    await show()
    assert.ok(!container.innerHTML.includes('Jack and Jesse are working…'))
    assert.ok(container.innerHTML.includes('Thinking…'))
  } finally {
    await act(() => root.unmount())
    for (const [key, descriptor] of originals)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
  }
})

test('idle, disconnected and reconnecting Bots do not look like they are composing', () => {
  for (const snapshot of [
    { state: 'idle' },
    { state: 'disconnected' },
    { state: 'active', phase: 'resume_disconnected' },
  ] as RuntimeExecution[]) {
    states.set('bot', snapshot)
    assert.ok(!render().includes('data-open="true"'))
  }
})

test("the working line's face cycles its working frames", () => {
  states.set('bot', { state: 'active', channelIds: ['chat'] })
  avatars.length = 0
  render()
  assert.equal(avatars.length, 1)
  assert.equal(avatars[0].looping, true)
  // A closed line is hidden: any face it keeps holds still.
  states.set('bot', { state: 'idle' })
  avatars.length = 0
  render()
  assert.ok(avatars.every((props) => !props.looping))
})

test("a member without the Bot's session sees activity only in the listed chat", () => {
  states.clear()
  const listed = (channelId: string) =>
    renderToStaticMarkup(
      createElement(Typing, {
        agents: [
          {
            sessionId: 'bot',
            title: 'Atlas',
            ownerId: 'owner',
            runtimeState: {
              state: 'active',
              schemaVersion: 2,
              phase: 'working',
              channelIds: ['chat'],
            },
          },
        ],
        channelId,
      }),
    )

  assert.ok(listed('chat').includes('Thinking…'))
  assert.ok(!listed('elsewhere').includes('data-open="true"'))
  states.set('bot', { state: 'idle' })
  assert.ok(!listed('chat').includes('data-open="true"'))
  states.clear()
})

test('fallbackBot reuses the Thinking… row when no live turn is typing and yields to live work', () => {
  states.set('bot', { state: 'idle' })
  const fallbackMarkup = renderToStaticMarkup(
    createElement(Typing, { agents, channelId: 'chat', fallbackBot: agents[0] }),
  )

  assert.ok(fallbackMarkup.includes('data-open="true"'))
  assert.ok(fallbackMarkup.includes('data-fallback="true"'))
  assert.ok(fallbackMarkup.includes('aria-label="Atlas is thinking"'))
  assert.ok(fallbackMarkup.includes('Thinking…'))
  assert.ok(fallbackMarkup.includes('codex-shimmer-text'))
  assert.ok(fallbackMarkup.includes('transition-delay:0ms'))

  // Live typing in this channel takes precedence over the fallback row.
  states.set('bot', running())
  const liveMarkup = renderToStaticMarkup(
    createElement(Typing, { agents, channelId: 'chat', fallbackBot: agents[0] }),
  )

  assert.ok(liveMarkup.includes('Checking how the Bot list is filtered'))
  assert.ok(!liveMarkup.includes('data-fallback="true"'))
  assert.ok(!liveMarkup.includes('Thinking…'))
})

test('a long chat wait shows one tip for the whole crowd, gone when it ends or one asks', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  const { createRoot } = await import('react-dom/client')
  const { setActivityDetailLevel } = await import('../../mexerica/activity-detail/preference')
  const { setWaitingTipsEnabled } = await import('../../mexerica/waiting-tip/preference')
  const { TIP_DELAY_MS } = await import('../../mexerica/waiting-tip/WaitingTipLine')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const pair = [
    { sessionId: 'jack', title: 'Jack' },
    { sessionId: 'jesse', title: 'Jesse' },
  ] as ChannelAgent[]
  const tips = () => container.querySelectorAll('[data-waiting-tip]').length
  const show = () =>
    act(() => root.render(createElement(Typing, { agents: pair, channelId: 'chat', messages: [] })))
  const wait = () => act(async () => void jest.advanceTimersByTime(TIP_DELAY_MS))
  const bothWork = async () => {
    states.set('jack', running())
    states.set('jesse', running())
    await show()
    await wait()
  }

  jest.useFakeTimers()
  try {
    states.clear()
    await bothWork()
    assert.equal(tips(), 1)
    // The tip sits outside the line's status region, so it is never read out on its own.
    assert.equal(container.querySelector('[role="status"] [data-waiting-tip]'), null)

    states.clear()
    await show()
    assert.equal(tips(), 0)

    await bothWork()
    states.set(
      'jesse',
      running({ requests: [{ waitId: 'w', kind: 'agent-permission', ref: 'c', createdAt: 1 }] }),
    )
    await show()
    assert.equal(tips(), 0)

    await bothWork()
    await act(async () => setActivityDetailLevel('zen'))
    assert.equal(tips(), 0)
    await act(async () => setActivityDetailLevel('everything'))
    await act(async () => setWaitingTipsEnabled(false))
    assert.equal(tips(), 0)
  } finally {
    setActivityDetailLevel('everything')
    setWaitingTipsEnabled(true)
    jest.useRealTimers()
    await act(() => root.unmount())
    for (const [key, descriptor] of originals)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
  }
})

/** A chat with one person's post `ago` milliseconds old, and whatever came after it. */
const posts = (ago: number, ...after: ('agent' | 'user')[]) =>
  (['user', ...after] as const).map((type, index) => ({
    id: `m${index}`,
    role: type === 'user' ? 'user' : 'assistant',
    parts: [],
    metadata: {
      version: 1,
      sender: { type, id: type, displayName: type },
      source: type === 'user' ? 'nuphos' : 'agent.thread',
      sentAt: new Date(Date.now() - ago).toISOString(),
    },
  })) as never

test('a silent Bot brings one notice with a way to keep waiting, and no stop', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  const { createRoot } = await import('react-dom/client')
  const { SLOW_START_MS } = await import('../../mexerica/slow-start/rule')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const pair = [
    { sessionId: 'jack', title: 'Jack' },
    { sessionId: 'jesse', title: 'Jesse' },
  ] as ChannelAgent[]
  let chat = 0
  const notices = () => container.querySelectorAll('[data-slow-start]').length
  const tips = () => container.querySelectorAll('[data-waiting-tip]').length
  const buttons = () =>
    [...container.querySelectorAll('[data-slow-start] button')].map((b) => b.textContent)
  const show = (messages: never, canReply = true) =>
    act(() =>
      root.render(
        createElement(Typing, {
          agents: pair,
          channelId: `chat-${String(chat)}`,
          messages,
          canReply,
        }),
      ),
    )
  const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms))
  const answering = (phase: string, extra: Partial<RuntimeExecution> = {}) =>
    running({ phase, channelIds: [`chat-${String(chat)}`], tools: [], ...extra })
  // A new turn starts before the AI picks it up.
  const newWait = (phase = 'starting') => {
    chat += 1
    states.clear()
    states.set('jack', answering(phase))
    states.set('jesse', answering(phase))
  }

  jest.useFakeTimers()
  try {
    newWait()
    const asked = posts(0)

    await show(asked)
    await wait(SLOW_START_MS - 1)
    assert.equal(notices(), 0)
    await wait(1)
    assert.equal(notices(), 1)
    assert.equal(tips(), 0)
    assert.deepEqual(buttons(), ['Keep waiting'])
    await act(async () =>
      (container.querySelector('[data-slow-start] button') as unknown as HTMLElement).click(),
    )
    assert.equal(notices(), 0)
    assert.equal(tips(), 0)

    // The count is from the send, so a chat opened late shows it at once.
    newWait()
    await show(posts(SLOW_START_MS))
    await wait(0)
    assert.equal(notices(), 1)
    // The first sign of life closes it, and it does not come back between two steps.
    states.set('jesse', answering('thinking'))
    await show(posts(SLOW_START_MS))
    assert.equal(notices(), 0)
    states.set('jesse', answering('working'))
    await show(posts(SLOW_START_MS))
    assert.equal(notices(), 0)

    newWait()
    await show(posts(SLOW_START_MS, 'agent'))
    await wait(0)
    assert.equal(notices(), 0)

    newWait()
    states.set(
      'jack',
      answering('waiting_for_input', {
        requests: [{ waitId: 'w', kind: 'question', createdAt: 1 }],
      }),
    )
    await show(posts(SLOW_START_MS))
    await wait(0)
    assert.equal(notices(), 0)

    // Someone who only reads sees the sentence and nothing to press.
    newWait()
    await show(posts(SLOW_START_MS), false)
    await wait(0)
    assert.equal(notices(), 1)
    assert.deepEqual(buttons(), [])
  } finally {
    jest.useRealTimers()
    await act(() => root.unmount())
    for (const [key, descriptor] of originals)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
  }
})

// The closed line stays mounted, and a shimmer nobody sees redrew the window on every frame.
test('the shimmer rests while the line is closed and runs while it is open', () => {
  const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8')
  const closed = "[data-open='false'] > .t-collapse-inner .codex-shimmer-text"
  const paused = () => {
    const { document } = new Window()

    document.body.innerHTML = render()

    return document.querySelectorAll(closed).length
  }

  assert.ok(css.includes(`${closed} {\n    animation-play-state: paused;`))

  states.set('bot', running())
  assert.equal(paused(), 0)
  states.delete('bot')
  assert.equal(paused(), 1)
})
