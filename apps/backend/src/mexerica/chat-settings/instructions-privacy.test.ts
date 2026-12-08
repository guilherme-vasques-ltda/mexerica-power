import { expect, test } from 'bun:test'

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
  const channel = { userId: 'owner', teamId, kind: 'channel', instructions: 'Shared setup.' }

  expect(view(channel, 'member')).toHaveProperty('instructions', 'Shared setup.')
})
