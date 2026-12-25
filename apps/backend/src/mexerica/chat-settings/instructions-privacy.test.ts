import { expect, test } from 'bun:test'

import { BOT_DISCOVERY_INSTRUCTIONS } from '@/lib/agent/bot-starters'
import { renderBot } from '@/mexerica/agent-prompt/identity'
import { instructionsShownTo } from './instructions-privacy'
import { serializeConversationForViewer } from '@/routes/agent/conversation-view'

import type { NuphosUser } from '@/lib/identity'

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const brief = 'Private standing brief.'
const view = (doc: Record<string, unknown> & { userId: string }, viewerId: string) =>
  serializeConversationForViewer(
    doc,
    { id: viewerId } as NuphosUser,
    new Map(),
    null,
    doc.userId === viewerId ? 'owner' : 'view',
  )

// A Bot made a Task keeps the instructions it had; the people it is then shared with
// read the Task, never the brief its owner wrote.
test("a reader who is not the owner gets the conversation without the Bot's instructions", () => {
  const task = { userId: 'owner', teamId, instructions: brief }

  expect(view(task, 'teammate')).not.toHaveProperty('instructions', brief)
  expect(JSON.parse(JSON.stringify(view(task, 'teammate')))).not.toHaveProperty('instructions')
  expect(view(task, 'owner')).toHaveProperty('instructions', brief)
})

test("a group chat's shared setup stays with every member", () => {
  const group = { userId: 'owner', teamId, kind: 'channel', group: true, instructions: 'Shared.' }

  expect(view(group, 'member')).toHaveProperty('instructions', 'Shared.')
})

test('a chat that is not a group keeps its instructions from other readers', () => {
  const chat = { userId: 'owner', teamId, kind: 'channel', instructions: brief }

  expect(JSON.parse(JSON.stringify(view(chat, 'member')))).not.toHaveProperty('instructions')
})

test('only the untouched setup script stays outside the mission editor and Bot identity', () => {
  const original = { userId: 'owner', name: 'Lia', instructions: BOT_DISCOVERY_INSTRUCTIONS }
  const changed = { ...original, instructions: original.instructions + ' Review releases.' }

  expect(instructionsShownTo(original, 'owner')).toBeUndefined()
  expect(renderBot(original)).not.toContain(original.instructions)
  expect(instructionsShownTo(changed, 'owner')).toBe(changed.instructions)
  expect(renderBot(changed)).toContain('Review releases.')
  expect(instructionsShownTo({ ...original, group: true }, 'owner')).toBe(original.instructions)
})
