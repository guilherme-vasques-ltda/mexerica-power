import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import { promptMeta } from '@/lib/claude-code-preview/openab-acp-session'
import { mexericaBotCapabilities } from '@/mexerica/default-model/apply'

import { TURN_META, turnUndoCapabilities, turnUndoContext, turnUndoMeta } from './meta'

const turn = {
  teamId: 'team-1',
  sessionId: 'conversation-1',
  turnKey: 'request-1',
  owner: 'user-1',
}
// The shape the Desktop reads (apps/desktop/shared/mexerica/turn-undo.ts).
const fixture = JSON.parse(
  readFileSync(
    join(import.meta.dir, '../../../../desktop/shared/mexerica/turn-undo.fixture.json'),
    'utf8',
  ),
) as Record<string, unknown>

describe('turnUndoMeta', () => {
  test('names the round in the shape the Desktop reads', () => {
    expect(turnUndoMeta(turn, true)).toEqual(fixture)
  })

  test('sends nothing when the key is off or the round has no key', () => {
    expect(turnUndoMeta(turn, false)).toEqual({})
    expect(turnUndoMeta({ ...turn, turnKey: '' }, true)).toEqual({})
    expect(turnUndoMeta(undefined, true)).toEqual({})
  })

  test('adds nothing else to the prompt', () => {
    const meta = turnUndoMeta(turn, true)[TURN_META] as Record<string, unknown>

    expect(Object.keys(meta).sort((a, b) => a.localeCompare(b))).toEqual([
      'owner',
      'sessionId',
      'teamId',
      'turnKey',
      'v',
    ])
  })

  test('promptMeta carries the round next to the session meta', () => {
    const { _meta } = promptMeta(false, { mcpServers: [], turn }) as {
      _meta: Record<string, unknown>
    }

    expect(_meta[TURN_META]).toEqual(fixture[TURN_META])
    expect(promptMeta(false, { mcpServers: [] })).not.toHaveProperty(['_meta', TURN_META])
  })

  test('the capability follows the key', () => {
    expect(turnUndoCapabilities()).toEqual({ turnUndo: 2 })
    expect(mexericaBotCapabilities()).toMatchObject({ turnUndo: 2 })
  })
})

describe('turnUndoContext', () => {
  test('the conversation owner is the round owner, and the run’s own key is its key', () => {
    expect(
      turnUndoContext({
        teamId: 'team-1',
        conversationId: 'conversation-1',
        undoKey: 'request-1',
        userId: 'sender',
        conversationOwnerUserId: 'user-1',
      }),
    ).toEqual(turn)
    expect(
      turnUndoMeta(turnUndoContext({ teamId: 't', conversationId: 'c', userId: 'u' }), true),
    ).toEqual({})
  })
})
