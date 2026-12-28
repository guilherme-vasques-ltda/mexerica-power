import { expect, mock, test } from 'bun:test'

import { compactionTurnKey } from './active-turn'
import { withoutCompactionReplies } from './handed-on'

import type {
  ClaudeCodeAutonomousContext,
  ClaudeCodeAutonomousPermission,
  ClaudeCodeAutonomousUpdate,
} from '@/lib/claude-code-preview/autonomous-session-observer'

const text = { kind: 'text', text: 'Compaction completed.' }
const complete = { kind: 'complete' }

function setup(handedOffTurnKey: string | undefined, open = true) {
  const state = { open }
  const handler = {
    update: mock((_update: ClaudeCodeAutonomousUpdate) => {}),
    permission: mock(async (_permission: ClaudeCodeAutonomousPermission) => ({
      outcome: { outcome: 'selected' as const, optionId: 'allow' },
    })),
  }
  const unfinished = mock(async () => state.open)
  const end = mock(async () => {
    state.open = false
  })
  const shown = withoutCompactionReplies(handler, { unfinished, end })
  const context: ClaudeCodeAutonomousContext = {
    teamId: 'team',
    conversationId: 'bot',
    userId: 'owner',
    conversationOwnerUserId: 'owner',
    locale: 'en-US',
    ...(handedOffTurnKey ? { handedOffTurnKey } : {}),
  }
  const send = async (update: object) => {
    await shown.update({ ...context, update } as ClaudeCodeAutonomousUpdate)
  }

  return { handler, unfinished, end, shown, context, send }
}

test('what a handed on compaction still writes opens no reply, and its end is recorded', async () => {
  const { handler, end, send } = setup(compactionTurnKey())

  await send(text)
  await send(complete)
  expect(handler.update).not.toHaveBeenCalled()
  expect(end).toHaveBeenCalledTimes(1)
})

test('a reply the agent starts after its compaction is still shown', async () => {
  const { handler, send } = setup(compactionTurnKey())

  await send(text)
  await send(complete)
  await send({ kind: 'text', text: 'The build finished.' })
  await send(complete)
  expect(handler.update).toHaveBeenCalledTimes(2)
})

test('a connection lost again leaves it on record; an agent that died ends it', async () => {
  const { handler, end, send } = setup(compactionTurnKey())

  await send({ kind: 'interrupted', reason: 'runtime_connection_lost' })
  expect(end).not.toHaveBeenCalled()
  await send({ kind: 'interrupted', reason: 'runtime_interrupted', message: 'stopped' })
  expect(end).toHaveBeenCalledTimes(1)
  expect(handler.update).not.toHaveBeenCalled()
})

test('a compaction left alone after a restart is allowed no tool', async () => {
  const { handler, shown, context } = setup(compactionTurnKey())

  expect(await shown.permission(context as ClaudeCodeAutonomousPermission)).toEqual({
    outcome: { outcome: 'cancelled' },
  })
  expect(handler.permission).not.toHaveBeenCalled()
})

test('any other turn passes through without a lookup', async () => {
  for (const key of [undefined, 'a-person-turn']) {
    const { handler, unfinished, shown, context, send } = setup(key)

    await send(text)
    await shown.permission(context as ClaudeCodeAutonomousPermission)
    expect(handler.update).toHaveBeenCalledTimes(1)
    expect(handler.permission).toHaveBeenCalledTimes(1)
    expect(unfinished).not.toHaveBeenCalled()
  }
})
