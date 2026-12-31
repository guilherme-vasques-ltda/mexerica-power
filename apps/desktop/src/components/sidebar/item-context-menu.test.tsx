// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'

import type { AgentConversation } from '../../api'
import type { ReactElement } from 'react'

const calls: string[] = []

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'me' }) }))
mock.module('../agent/channelPeople', () => ({
  leaveSession: (sessionId: string, teamId: string, viewerId: string) => {
    calls.push(`leave ${sessionId} ${teamId} ${viewerId}`)

    return Promise.resolve()
  },
}))

const { chatSidebarItem } = await import('./chat-item')
const { SidebarItemContextMenu } = await import('./item-context-menu')

type MenuItem = { key: string; label: string; disabled?: boolean; onSelect: () => void }

const conversation: AgentConversation = {
  sessionId: 'chat-a',
  title: 'Launch',
  firstMessage: '',
  messageCount: 0,
  createdAt: '2026-11-16T00:00:00Z',
  lastActiveAt: '2026-11-16T00:00:00Z',
}
const ignore = () => {
  /* not under test */
}

function menuFor(row: Partial<AgentConversation>): MenuItem[] {
  const item = chatSidebarItem({
    conversation: { ...conversation, ...row },
    teamId: 'team-a',
    active: false,
    runtimeState: undefined,
    unread: false,
  })
  const element = SidebarItemContextMenu({
    menu: { x: 0, y: 0, item },
    teamId: 'team-a',
    onClose: ignore,
    canFavorite: () => false,
    favoriteMatch: ignore,
    toggleFavorite: ignore,
    renameChat: ignore,
    archiveChat: async (sessionId) => {
      calls.push(`archive ${sessionId}`)
    },
    confirmArchiveBot: ignore,
    confirmLeaveChat: (sessionId) => {
      calls.push(`confirm chat ${sessionId}`)
    },
    confirmLeaveTask: (sessionId) => {
      calls.push(`confirm leave ${sessionId}`)
    },
    unlinkChat: () => Promise.resolve(),
    changeGroupPhoto: (chat) => {
      calls.push(`change photo ${JSON.stringify(chat)}`)
    },
  }) as ReactElement<{ items: MenuItem[] }>

  return element.props.items
}
const labels = (row: Partial<AgentConversation>) => menuFor(row).map((item) => item.label)

test('a watched group can be unwatched, except for external or older listings', () => {
  const group = { kind: 'channel' as const, group: true as const }

  assert.ok(labels({ ...group, watching: true }).includes('Unwatch chat'))
  assert.ok(labels({ ...group, watching: false }).includes('Watch chat'))
  assert.ok(!menuFor(group).some((item) => item.key === 'watch'))
  assert.ok(
    !menuFor({ ...group, watching: true, external: 'slack' }).some((item) => item.key === 'watch'),
  )
})

test('a group chat asks for confirmation from its menu, by a member and by its owner', () => {
  for (const isOwner of [false, true]) {
    const items = menuFor({ kind: 'channel', isOwner })

    assert.ok(items.some((item) => item.label === 'Leave channel'))
    assert.ok(!items.some((item) => item.label.startsWith('Archive')))
    calls.length = 0
    items.find((item) => item.key === 'leave')?.onSelect()
    assert.deepEqual(calls, ['confirm chat chat-a'])
  }
})

test('a Task shared with you is left from its menu after a confirmation, only for you', () => {
  const items = menuFor({ isOwner: false })

  assert.ok(items.some((item) => item.label === 'Leave job'))
  calls.length = 0
  items.find((item) => item.key === 'leave')?.onSelect()
  // Leaving may lose access, so it asks first instead of leaving at once.
  assert.deepEqual(calls, ['confirm leave chat-a'])
})

test('a Task shared with you is archived from its menu too, for you alone, at once', () => {
  const items = menuFor({ isOwner: false })

  assert.deepEqual(
    items.slice(-2).map((item) => item.label),
    ['Leave job', 'Archive Job'],
  )
  calls.length = 0
  items.find((item) => item.key === 'archive')?.onSelect()
  assert.deepEqual(calls, ['archive chat-a'])
})

test('a Task and a Bot keep Archive', () => {
  assert.ok(labels({ isOwner: true }).includes('Archive Job'))
  assert.ok(labels({ avatar: '05-rembrandt', isOwner: true }).includes('Archive Agent'))
  assert.ok(!labels({ isOwner: true }).includes('Leave channel'))
  assert.ok(!labels({ isOwner: true }).includes('Leave job'))
})

test("a Bot's chat row copies the Bot's id, the one MCP and the API take for the Bot", async () => {
  const copied: string[] = []

  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard: { writeText: async (text: string) => void copied.push(text) } },
    configurable: true,
  })
  // In Bots, a Bot with a chat is listed as that chat: the row is the chat, the Bot is its face.
  const items = menuFor({ kind: 'channel', faces: [{ id: 'bot-a', name: 'Bot', agent: {} }] })
  const copyId = items.find((item) => item.label === 'Copy Agent code')

  copyId?.onSelect()
  await Promise.resolve()
  assert.deepEqual(copied, ['bot-a'])
})

test('Move to on a pinned Bot unpins it first, so it shows in the Session', async () => {
  const { queryClient } = await import('../../lib/query/client')
  const { homeKeys } = await import('../../mexerica/home/queries')
  const toggled: string[] = []

  queryClient.setQueryData(homeKeys.capabilities('team-a', 'me'), true)
  queryClient.setQueryData(homeKeys.sections('team-a', 'me'), {
    sections: [{ id: 's1', name: 'Loja', collapsed: false, sessionIds: [] }],
    revision: 1,
    updatedAt: null,
  })
  const bot = { key: 'agent-session:a', label: 'Ana', enabled: true, bot: true }
  const menu = (pinned: boolean) =>
    (
      SidebarItemContextMenu({
        menu: { x: 0, y: 0, item: bot },
        teamId: 'team-a',
        onClose: ignore,
        canFavorite: () => true,
        favoriteMatch: () => (pinned ? { label: 'Ana', key: bot.key } : undefined),
        toggleFavorite: (item) => toggled.push(item.key),
        renameChat: ignore,
        archiveChat: () => Promise.resolve(),
        confirmArchiveBot: ignore,
        confirmLeaveTask: ignore,
        confirmLeaveChat: ignore,
        changeGroupPhoto: ignore,
        unlinkChat: () => Promise.resolve(),
      }) as ReactElement<{ items: MenuItem[] }>
    ).props.items

  menu(true)
    .find((item) => item.key === 'move-to:s1')
    ?.onSelect()
  assert.deepEqual(toggled, ['agent-session:a'])
  menu(false)
    .find((item) => item.key === 'move-to:s1')
    ?.onSelect()
  assert.deepEqual(toggled, ['agent-session:a'], 'an unpinned Bot is not toggled')
  queryClient.clear()
})

test('only its owner moves a Bot to a project; a teammate reads which one it is in', async () => {
  const { queryClient } = await import('../../lib/query/client')
  const { projectKeys } = await import('../../mexerica/projects/queries')
  const projects = (row: Partial<AgentConversation> & { mexericaProjectId?: string }) =>
    menuFor({ avatar: '05-rembrandt', ...row })
      .filter((item) => item.key.startsWith('project:') && item.label)
      .map((item) => `${item.label}${item.disabled ? ' (only read)' : ''}`)
  const all = ['Shop', 'Fair', 'No project']

  queryClient.setQueryData(projectKeys.list('team-a', 'me'), [
    { id: 'p1', name: 'Shop' },
    { id: 'p2', name: 'Fair' },
  ])
  assert.deepEqual(projects({ isOwner: true }), all)
  assert.deepEqual(projects({}), all, 'an older server does not say whose it is')
  // An administrator is refused too: the server asks for the owner of the Bot, whatever the role.
  for (const canManage of [false, true]) {
    const theirs = { isOwner: false, canManage }

    assert.deepEqual(projects(theirs), [])
    assert.deepEqual(projects({ ...theirs, mexericaProjectId: 'p2' }), ['Fair (only read)'])
    assert.deepEqual(projects({ ...theirs, mexericaProjectId: 'hidden' }), [])
  }
  queryClient.clear()
})

test("a group chat's owner changes its photo from its menu, beside Rename channel", () => {
  const items = menuFor({ kind: 'channel', group: true, isOwner: true, groupPhoto: 'cGhvdG8=' })
  const rename = items.findIndex((item) => item.label === 'Rename channel')

  assert.equal(items[rename + 1]?.label, 'Change photo')
  calls.length = 0
  items[rename + 1]?.onSelect()
  assert.deepEqual(
    calls.map((call) => JSON.parse(call.slice('change photo '.length))),
    [{ groupPhoto: 'cGhvdG8=', sessionId: 'chat-a', title: 'Launch' }],
  )
})

test("only the owner changes a group chat's photo, as in its header, and never a Slack one's", () => {
  assert.ok(!labels({ kind: 'channel', group: true, isOwner: false }).includes('Change photo'))
  assert.ok(
    !labels({ kind: 'channel', group: true, isOwner: true, external: 'slack' }).includes(
      'Change photo',
    ),
  )
  // A Bot's chat wears the Bot's face, which Change avatar changes.
  const bot = labels({
    kind: 'channel',
    isOwner: true,
    faces: [{ id: 'bot-a', name: 'Bot', agent: {} }],
  })

  assert.ok(!bot.includes('Change photo'))
  assert.ok(bot.includes('Change avatar'))
})
