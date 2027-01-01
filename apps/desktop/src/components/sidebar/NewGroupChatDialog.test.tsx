// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'

const calls: unknown[][] = []
const joined = new Set<string>()
let missing = ''
let staleView = false
let reserved = false
let failMembers = false
const bridge: Record<string, unknown> = {}

mock.module('../../api', () => ({
  api: {
    atlasListTeamMembers: () =>
      failMembers
        ? Promise.reject(new Error('offline'))
        : Promise.resolve([
            { id: 'me', name: 'Me', email: 'me@example.com' },
            { id: 'richard', name: 'Richard', email: 'richard@example.com' },
          ]),
    agentGetConversationParticipants: async () => {
      if (staleView) throw new Error('offline')

      return { participants: joined.has('richard') ? [{ id: 'richard' }] : [] }
    },
    agentListChannelAgents: async () => ({
      agents: [...joined].filter((id) => id !== 'richard').map((sessionId) => ({ sessionId })),
    }),
    agentCreateChannel: (...args: unknown[]) => {
      calls.push(['create', ...args])
      joined.clear()

      return Promise.resolve({ sessionId: 'made-group' })
    },
    agentInviteConversationParticipants: (...args: unknown[]) => {
      calls.push(['invite', ...args])
      for (const id of args[2] as string[]) joined.add(id)

      return Promise.resolve({ participants: [], generalAccess: 'none' })
    },
    agentAddChannelAgent: (...args: unknown[]) => {
      calls.push(['agent', ...args])
      if (args[2] === missing) return Promise.reject(new Error('offline'))
      joined.add(String(args[2]))

      return Promise.resolve()
    },
  },
}))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'me' }) }))
mock.module('../agent/useTeamDirectory', () => ({
  useTeamDirectory: () => [{ id: 'me', bots: [{ sessionId: 'support-bot', reserved }] }],
}))
mock.module('../agent/channelPeople', () => ({
  addableAgents: () => [{ id: 'support-bot', name: 'Support Lead', email: '', agent: {} }],
  teammateBots: () => [
    {
      id: 'sre-bot',
      name: 'SRE Bot · Yuanlin',
      email: 'yuanlin@example.com',
      agent: {},
      guest: true,
    },
  ],
}))
mock.module('../channels/channelKind', () => ({ markChannel: () => null }))
mock.module('../ui/toast', () => ({ toast: { apiError: () => null, error: () => null } }))
mock.module('../Modal', () => ({
  Modal: ({ children, title }: { children: ReactNode; title: string }) =>
    createElement('div', { 'data-modal': title }, children),
}))
// The picker as one button per person, so a test can pick by name.
mock.module('../../mexerica/channels/MemberPicker', () => ({
  MemberPicker: ({
    invitable,
    retryMembers,
    onToggle,
  }: {
    retryMembers?: () => void
    invitable: { id: string; name: string }[]
    onToggle: (member: { id: string; name: string }) => void
  }) =>
    createElement(
      'div',
      null,
      retryMembers &&
        createElement(
          'button',
          { type: 'button', 'data-retry': '', onClick: retryMembers },
          'Retry',
        ),
      invitable.map((member) =>
        createElement(
          'button',
          {
            key: member.id,
            type: 'button',
            'data-pick': member.id,
            onClick: () => onToggle(member),
          },
          member.name,
        ),
      ),
    ),
}))

const { NewGroupChatDialog } = await import('./NewGroupChatDialog')
const { queryClient } = await import('../../lib/query/client')

async function mount() {
  const dom = Object.assign(new Window(), { api: bridge })
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement,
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
  const opened: string[] = []
  let closed = 0

  await act(async () =>
    root.render(
      createElement(NewGroupChatDialog, {
        teamId: 'team',
        onClose: () => closed++,
        onCreated: (id: string) => opened.push(id),
      }),
    ),
  )
  const el = (selector: string) => container.querySelector(selector) as unknown as HTMLElement

  return {
    opened,
    closed: () => closed,
    click: (selector: string) => act(async () => el(selector).click()),
    type: (value: string) =>
      act(async () => {
        const input = el('input[aria-label="Channel name"]') as HTMLInputElement
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')
          ?.set as (v: string) => void

        setter.call(input, value)
        input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
      }),
    text: () => container.textContent,
    has: (selector: string) => container.querySelector(selector) !== null,
    unmount: async () => {
      await act(() => root.unmount())
      await dom.happyDOM.close()
      for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else Reflect.deleteProperty(globalThis, key)
      }
    },
  }
}

test('Create makes the chat with its name and members, then opens it', async () => {
  calls.length = 0
  const ui = await mount()

  try {
    // The viewer is in every chat they make, so they are not offered.
    assert.equal(ui.has('[data-pick="me"]'), false)
    await ui.type('  Launch  ')
    await ui.click('[data-pick="richard"]')
    await ui.click('[data-pick="support-bot"]')
    assert.deepEqual(calls, [])
    assert.match(ui.text(), /everyone here talk to it/)
    assert.match(ui.text(), /Anything that needs approval/)
    await ui.click('button[type="submit"]')
    assert.deepEqual(calls, [
      ['create', 'team', true, 'Launch'],
      ['invite', 'made-group', 'team', ['richard'], false],
      ['agent', 'made-group', 'team', 'support-bot', undefined],
    ])
    assert.deepEqual(ui.opened, ['made-group'])
  } finally {
    await ui.unmount()
  }
})

test('a channel asks for its name before anything exists, and takes it without the #', async () => {
  calls.length = 0
  const ui = await mount()

  try {
    await ui.click('button[type="submit"]')
    assert.deepEqual(calls, [])
    assert.match(ui.text(), /Give the channel a name/)
    await ui.type('# ')
    await ui.click('button[type="submit"]')
    assert.deepEqual(calls, [])
    await ui.type('#launch')
    await ui.click('button[type="submit"]')
    assert.deepEqual(calls, [['create', 'team', true, 'launch']])
    assert.deepEqual(ui.opened, ['made-group'])
  } finally {
    await ui.unmount()
  }
})

test('Cancel creates nothing', async () => {
  calls.length = 0
  const ui = await mount()

  try {
    await ui.type('Launch')
    await ui.click('[data-pick="richard"]')
    await ui.click('[data-cancel]')
    assert.deepEqual(calls, [])
    assert.equal(ui.closed(), 1)
    assert.deepEqual(ui.opened, [])
  } finally {
    await ui.unmount()
  }
})

test('one teammate Bot still creates a group, telling the owner can read it', async () => {
  calls.length = 0
  const ui = await mount()

  try {
    assert.equal(ui.has('[data-guest-notice]'), false)
    await ui.type('Launch')
    await ui.click('[data-pick="sre-bot"]')
    assert.equal(ui.has('[data-guest-notice]'), true)
    assert.match(ui.text(), /Everyone here sees each message/)
    assert.doesNotMatch(ui.text(), /Anything that needs approval/)
    await ui.click('button[type="submit"]')
    assert.deepEqual(calls, [
      ['create', 'team', true, 'Launch'],
      ['agent', 'made-group', 'team', 'sre-bot', true],
    ])
    assert.deepEqual(ui.opened, ['made-group'])
  } finally {
    await ui.unmount()
  }
})

test('your own Bot opens a new group without the owner notice', async () => {
  calls.length = 0
  const ui = await mount()

  try {
    await ui.type('Launch')
    await ui.click('[data-pick="support-bot"]')
    assert.equal(ui.has('[data-guest-notice]'), false)
    assert.match(ui.text(), /Anything that needs approval/)
    assert.doesNotMatch(ui.text(), /Open chat · Support Lead/)
    await ui.click('button[type="submit"]')
    assert.deepEqual(calls, [
      ['create', 'team', true, 'Launch'],
      ['agent', 'made-group', 'team', 'support-bot', undefined],
    ])
  } finally {
    await ui.unmount()
  }
})

test('a name, or a second pick, keeps it a group chat', async () => {
  calls.length = 0
  const ui = await mount()

  try {
    await ui.type('Launch')
    await ui.click('[data-pick="sre-bot"]')
    // Its owner can read a group too, so the notice shows there as well.
    assert.equal(ui.has('[data-guest-notice]'), true)
    await ui.click('button[type="submit"]')
    assert.deepEqual(calls, [
      ['create', 'team', true, 'Launch'],
      ['agent', 'made-group', 'team', 'sre-bot', true],
    ])
  } finally {
    await ui.unmount()
  }
})

test('a partial group lists missing members and retries only those in the same group', async () => {
  calls.length = 0
  missing = 'support-bot'
  const ui = await mount()

  try {
    await ui.type('Launch')
    await ui.click('[data-pick="richard"]')
    await ui.click('[data-pick="support-bot"]')
    await ui.click('button[type="submit"]')
    assert.deepEqual(ui.opened, [])
    assert.match(ui.text() ?? '', /1 of 2 joined.*Support Lead/)
    missing = ''
    await ui.click('button[type="submit"]')
    assert.deepEqual(ui.opened, ['made-group'])
    assert.deepEqual(
      calls.map((call) => call[0]),
      ['create', 'invite', 'agent', 'agent'],
    )
  } finally {
    missing = ''
    await ui.unmount()
  }
})

test('a failed read of the created group retries the read before any writes', async () => {
  calls.length = 0
  staleView = true
  const ui = await mount()

  try {
    await ui.type('Launch')
    await ui.click('[data-pick="richard"]')
    await ui.click('button[type="submit"]')
    assert.deepEqual(ui.opened, [])
    staleView = false
    await ui.click('button[type="submit"]')
    assert.deepEqual(ui.opened, ['made-group'])
    assert.deepEqual(
      calls.map((call) => call[0]),
      ['create', 'invite'],
    )
  } finally {
    staleView = false
    await ui.unmount()
  }
})

test('a reserved Bot and a second Bot cannot create a group', async () => {
  calls.length = 0
  reserved = true
  const ui = await mount()

  try {
    await ui.click('[data-pick="support-bot"]')
    await ui.click('[data-pick="sre-bot"]')
    await ui.click('button[type="submit"]')
    assert.deepEqual(calls, [])
  } finally {
    reserved = false
    await ui.unmount()
  }
})

test('a failed roster offers retry without dropping the picked Bot', async () => {
  failMembers = true
  calls.length = 0
  const ui = await mount()

  try {
    await ui.type('Launch')
    await ui.click('[data-pick="support-bot"]')
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
    assert.ok(ui.has('[data-retry]'))
    failMembers = false
    await ui.click('[data-retry]')
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
    await ui.click('[data-pick="richard"]')
    await ui.click('button[type="submit"]')
    assert.deepEqual(
      calls.map((c) => c[0]),
      ['create', 'invite', 'agent'],
    )
  } finally {
    failMembers = false
    await ui.unmount()
  }
})

test('a server that lists channels takes who sees the new one', async () => {
  calls.length = 0
  bridge.mexericaOpenChannels = async () => ({ channels: [], nextCursor: null })
  bridge.mexericaCreateChannel = async (...args: unknown[]) => {
    calls.push(['open', ...args])

    return { sessionId: 'made-group' }
  }
  queryClient.clear()
  const ui = await mount()

  try {
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
    await ui.type('launch')
    await ui.click('label:last-of-type > input[type="radio"]')
    await ui.click('button[type="submit"]')
    assert.deepEqual(calls, [['open', 'team', 'launch', 'reply']])
    assert.deepEqual(ui.opened, ['made-group'])
  } finally {
    delete bridge.mexericaOpenChannels
    delete bridge.mexericaCreateChannel
    await ui.unmount()
  }
})
