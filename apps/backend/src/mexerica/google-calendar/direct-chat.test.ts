import { describe, expect, test } from 'bun:test'

import { isHumanTurn } from '../device-apps/live-turn'

import { directChat } from './direct-chat'
import { eventInput } from './input'
import { calendarHandler, calendarToolModule } from './tools'

import type { DirectChatConversation, DirectChatDeps } from './direct-chat'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx: PreviewToolContext = {
  userId: 'ana',
  teamId: 'team',
  sessionId: 'bot-1',
  turnKey: 'turn-1',
  turnOrigin: 'user',
  locale: 'pt-BR',
}
const chat: DirectChatConversation = {
  sessionId: 'bot-1',
  userId: 'ana',
  teamId: 'team',
  avatar: '05-rembrandt',
}

const deps = (
  conversation: DirectChatConversation | null = chat,
  humanTurn = true,
  member = true,
  chatTurn = false,
): DirectChatDeps => ({
  conversation: async () => conversation,
  humanTurn: async () => humanTurn,
  chatTurn: async () => chatTurn,
  member: async () => member,
})

describe('the calendar only answers the owner in their direct chat with the Bot', () => {
  test('the direct chat, on the person’s own typed message, passes', async () => {
    expect(await directChat(ctx, deps())).toEqual({ botId: 'bot-1' })
    expect(await directChat({ ...ctx, bergaRole: 'specialist' }, deps())).toEqual({
      botId: 'bot-1',
    })
  })

  test('the person’s own post in their private chat with the Bot passes', async () => {
    const woken = { ...ctx, turnOrigin: 'trigger' as const, bergaRole: 'specialist' as const }

    expect(await directChat(woken, deps(chat, false, true, true))).toEqual({ botId: 'bot-1' })
  })

  const refused: [string, PreviewToolContext, DirectChatDeps][] = [
    ['an automation', { ...ctx, turnOrigin: 'automation' as never }, deps()],
    ['a chat’s wake that is not the person’s own', { ...ctx, turnOrigin: 'trigger' }, deps()],
    ['a chat’s post in a turn typed directly', ctx, deps(chat, false, true, true)],
    ['no live turn', { ...ctx, turnKey: undefined }, deps()],
    ['someone else’s conversation', { ...ctx, conversationOwnerUserId: 'bruno' }, deps()],
    ['Berga', { ...ctx, bergaRole: 'leader' }, deps()],
    ['a group chat', ctx, deps({ ...chat, group: true })],
    ['a channel', ctx, deps({ ...chat, kind: 'channel' })],
    ['a chat with other people', ctx, deps({ ...chat, participantIds: ['ana', 'bruno'] })],
    ['a chat with other Bots', ctx, deps({ ...chat, agentSessionIds: ['bot-2'] })],
    ['a room', ctx, deps({ ...chat, externalBotPrivateRoom: true })],
    ['a direct link for outsiders', ctx, deps({ ...chat, externalBotDirectLink: 'x' })],
    ['a Slack or Telegram chat', ctx, deps({ ...chat, external: 'slack' })],
    ['not a Bot', ctx, deps({ ...chat, avatar: undefined })],
    ['another person’s Bot', ctx, deps({ ...chat, userId: 'bruno' })],
    ['a Bot under another conversation', ctx, deps({ ...chat, parentSessionId: 'task-1' })],
    ['a project’s Bot', ctx, deps({ ...chat, projectBotOf: 'project-1' })],
    ['an archived Bot', ctx, deps({ ...chat, archivedAt: new Date() })],
    ['a message the person did not type in the app', ctx, deps(chat, false)],
    ['someone who left the team', ctx, deps(chat, true, false)],
    ['no conversation', ctx, deps(null)],
  ]

  for (const [name, context, d] of refused) {
    test(`refused: ${name}`, async () => {
      expect('problem' in (await directChat(context, d))).toBe(true)
    })
  }

  test('a group message dressed up as a direct request is not the person’s own turn', () => {
    const fromGroup = {
      messageId: 'm1',
      metadata: { source: 'slack.channel', sender: { type: 'user', id: 'ana' } },
    }
    const relayed = {
      messageId: 'm1',
      metadata: {
        source: 'nuphos',
        sender: { type: 'agent', id: 'bot-2', onBehalfOf: { id: 'ana' } },
      },
    }
    const typed = {
      messageId: 'm1',
      metadata: { source: 'nuphos', sender: { type: 'user', id: 'ana' } },
    }

    expect(isHumanTurn(fromGroup, 'm1', 'ana')).toBe(false)
    expect(isHumanTurn(relayed, 'm1', 'ana')).toBe(false)
    expect(isHumanTurn(typed, 'other', 'ana')).toBe(false)
    expect(isHumanTurn(typed, 'm1', 'ana')).toBe(true)
  })
})

describe('the calendar tools', () => {
  test('are absent while the calendar is not offered', () => {
    const module = calendarToolModule({
      enabled: () => false,
      direct: deps(),
      membership: async () => 0,
      calendar: {},
    })

    expect(module.definitions).toEqual([])
  })

  test('cannot invite anyone: no tool takes guests', () => {
    const module = calendarToolModule({
      enabled: () => true,
      direct: deps(),
      membership: async () => 0,
      calendar: {},
    })

    expect(JSON.stringify(module.definitions)).not.toContain('attendees')
  })

  test('refuse in a group before touching anything', async () => {
    let asked = false
    const module = calendarToolModule({
      enabled: () => true,
      direct: deps({ ...chat, group: true }),
      membership: async () => {
        asked = true

        return 0
      },
      calendar: {},
    })
    const result = await module.handlers(ctx).calendar_sources!({})

    expect(result.isError).toBe(true)
    expect(asked).toBe(false)
  })

  test('what a tool read leaves its mark on the conversation', async () => {
    const marked: string[][] = []
    const read = calendarHandler(
      ctx,
      {
        enabled: () => true,
        direct: deps(),
        membership: async () => 0,
        calendar: {},
        markRead: async (...mark) => {
          marked.push(mark)
        },
      },
      'calendar_events',
      async () => ({ events: [] }),
    )

    expect((await read({})).isError).toBeUndefined()
    expect(marked).toEqual([['bot-1', 'google-calendar']])
  })

  test('event times need an offset or a plain date', () => {
    expect(eventInput.safeParse({ start: '2026-12-20T10:00:00-03:00' }).success).toBe(true)
    expect(eventInput.safeParse({ start: '2026-12-20' }).success).toBe(true)
    expect(eventInput.safeParse({ start: '2026-12-20T10:00:00' }).success).toBe(false)
    expect(eventInput.safeParse({ timeZone: 'Not/AZone' }).success).toBe(false)
    expect(eventInput.safeParse({ attendees: ['not-an-email'] }).success).toBe(false)
  })
})
