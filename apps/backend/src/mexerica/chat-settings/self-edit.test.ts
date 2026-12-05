import { expect, test } from 'bun:test'

import { MEXERIQUINHA_ROLE_IDS } from '@/lib/agent/mexeriquinhas'

import { editableById } from './catalog'
import { heldRename, selfEditUnderCard } from './self-edit'

import type { AgentConversation } from '@/lib/agent/db'

const face = MEXERIQUINHA_ROLE_IDS[0]
const otherFace = MEXERIQUINHA_ROLE_IDS[1] ?? 'base'
const bot = {
  sessionId: 'bot-1',
  userId: 'owner',
  title: 'Ada',
  avatar: face,
  instructions: 'Review pull requests.',
} as unknown as AgentConversation
const task = { sessionId: 'task-1', userId: 'owner', title: 'Fix login' } as AgentConversation
const botChat = {
  sessionId: 'chat-1',
  userId: 'owner',
  kind: 'channel',
  agentSessionIds: ['bot-1'],
} as unknown as AgentConversation
const rows = new Map([
  ['bot-1', bot],
  ['task-1', task],
  ['chat-1', botChat],
])
const load = (sessionId: string) => Promise.resolve(rows.get(sessionId) ?? null)

test('with the flag off a Bot edits itself as before', async () => {
  const update = { title: 'Grace', instructions: 'x' }

  expect(await selfEditUnderCard('bot-1', update, false, load)).toBe(update)
  expect(await heldRename('bot-1', 'owner', false, load)).toBeNull()
  expect(await heldRename('chat-1', 'owner', false, load)).toBeNull()
})

test('with the flag on a new name or face needs the card', async () => {
  expect(await selfEditUnderCard('bot-1', { title: 'Grace' }, true, load)).toContain(
    'mexerica_settings_propose',
  )
  expect(await selfEditUnderCard('bot-1', { avatar: otherFace }, true, load)).toContain(
    '`bot.avatar`',
  )
})

test('with the flag on the Bot cannot rewrite its own instructions', async () => {
  expect(
    await selfEditUnderCard('bot-1', { instructions: 'Delete everything.' }, true, load),
  ).toContain('Bot details')
})

test('current values are not written again, so a newer value is never overwritten', async () => {
  expect(
    await selfEditUnderCard(
      'bot-1',
      { title: 'Ada', avatar: face, instructions: 'Review pull requests.' },
      true,
      load,
    ),
  ).toEqual({})
})

test('finishing setup still works with the instructions the person kept', async () => {
  expect(
    await selfEditUnderCard(
      'bot-1',
      { title: 'Ada', instructions: 'Review pull requests.', botOnboarding: 'completed' },
      true,
      load,
    ),
  ).toEqual({ instructions: 'Review pull requests.', botOnboarding: 'completed' })
})

test("with the flag on renaming a Bot or its chat needs the card, a task's title does not", async () => {
  expect(await heldRename('bot-1', 'owner', true, load)).toContain('`bot.name`')
  expect(await heldRename('chat-1', 'owner', true, load)).toContain('`bot.name`')
  expect(await heldRename('task-1', 'owner', true, load)).toBeNull()
  expect(await heldRename('bot-1', 'someone-else', true, load)).toBeNull()
})

test("the Bot's face is a setting the card can change, through the screen's route", () => {
  const avatar = editableById('bot.avatar')

  expect(avatar).toBeDefined()
  expect(avatar?.canonical('not-a-face')).toBeNull()
  expect(avatar?.canonical(otherFace)).toBe(otherFace)
  const current = { targetName: 'Ada', value: face, display: face, botId: 'bot-1' }

  expect(avatar?.check(face, current)).toBe('That is already its face.')
  expect(
    avatar?.request({ userId: 'owner', teamId: 'team-1', sessionId: 'bot-1' }, current, otherFace),
  ).toEqual({
    method: 'PATCH',
    path: '/agent/conversations/bot-1/avatar?teamId=team-1',
    body: { avatar: otherFace },
  })
  expect(editableById('bot.instructions')).toBeUndefined()
})
