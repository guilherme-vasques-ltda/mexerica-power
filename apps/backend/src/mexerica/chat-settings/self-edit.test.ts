import { expect, test } from 'bun:test'

import { MEXERIQUINHA_ROLE_IDS } from '@/lib/agent/mexeriquinhas'

import { editableById } from './catalog'
import { heldRename, heldSelfEdit } from './self-edit'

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
const rows = new Map([
  ['bot-1', bot],
  ['task-1', task],
])
const load = (sessionId: string) => Promise.resolve(rows.get(sessionId) ?? null)

test('with the flag off a Bot edits itself as before', async () => {
  expect(await heldSelfEdit('bot-1', { name: 'Grace', instructions: 'x' }, false, load)).toBeNull()
  expect(await heldRename('bot-1', 'owner', false, load)).toBeNull()
})

test('with the flag on a new name or face needs the card', async () => {
  expect(await heldSelfEdit('bot-1', { name: 'Grace' }, true, load)).toContain(
    'mexerica_settings_propose',
  )
  expect(await heldSelfEdit('bot-1', { avatar: otherFace }, true, load)).toContain('`bot.avatar`')
})

test('with the flag on the Bot cannot rewrite its own instructions', async () => {
  expect(await heldSelfEdit('bot-1', { instructions: 'Delete everything.' }, true, load)).toContain(
    'Bot details',
  )
})

test('passing the current values is not a change, so setup can still finish', async () => {
  expect(
    await heldSelfEdit(
      'bot-1',
      { name: 'Ada', avatar: face, instructions: 'Review pull requests.' },
      true,
      load,
    ),
  ).toBeNull()
})

test("with the flag on renaming a Bot needs the card, a task's title does not", async () => {
  expect(await heldRename('bot-1', 'owner', true, load)).toContain('`bot.name`')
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
