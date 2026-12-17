import { describe, expect, test } from 'bun:test'

import { conversationSummary } from '@/lib/agent/tools-session-summary'
import { serializeConversationDoc } from '@/routes/agent/conversation-doc'
import { listRow } from '@/routes/agent/list-row'

import {
  SESSION_CHECKPOINT_MAX_RAW_SUMMARY_LENGTH,
  SESSION_CHECKPOINT_MAX_SUMMARY_LENGTH,
  SESSION_CHECKPOINT_TOOL,
  normalizeSessionCheckpoint,
  sanitizeCheckpointSummary,
  serializeSessionCheckpoint,
  sessionCheckpointToolModule,
  updateSessionCheckpoint,
} from './session-checkpoint'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'

function makeContext(overrides: Partial<PreviewToolContext> = {}): PreviewToolContext {
  return {
    userId: 'user-1',
    teamId: 'team-1',
    sessionId: 'session-own',
    turnKey: 'turn-active-1',
    turnOrigin: 'user',
    locale: 'en-US',
    ...overrides,
  }
}

function parseToolText(result: ToolResult) {
  const first = result.content[0]

  if (first?.type !== 'text') throw new Error('Expected text tool result')

  return JSON.parse(first.text) as Record<string, unknown>
}

describe('session checkpoint sanitization and normalization', () => {
  test('sanitizes multiline, tab, control, format and bidi-control characters into one NFC line', () => {
    const raw =
      '  Step 1:\r\n\tCafe\u0301\u200B\u2060\uFEFF\u202E\u0000 tests\u001b[31m   on\t\nbackend\u007f  '

    expect(sanitizeCheckpointSummary(raw)).toBe('Step 1: Café tests[31m on backend')
  })

  test('truncates at 240 Unicode code points without splitting UTF-16 surrogate pairs', () => {
    const fitsEmoji = `${'a'.repeat(239)}🚀tail`
    const sanitizedFits = sanitizeCheckpointSummary(fitsEmoji)

    expect(Array.from(sanitizedFits)).toHaveLength(SESSION_CHECKPOINT_MAX_SUMMARY_LENGTH)
    expect(sanitizedFits).toBe(`${'a'.repeat(239)}🚀`)
    expect(sanitizedFits.toWellFormed()).toBe(sanitizedFits)

    const boundaryEmoji = `${'a'.repeat(240)}🚀`
    const sanitizedBoundary = sanitizeCheckpointSummary(boundaryEmoji)

    expect(sanitizedBoundary).toBe('a'.repeat(240))
    expect(sanitizedBoundary.toWellFormed()).toBe(sanitizedBoundary)
  })

  test('repairs lone UTF-16 surrogates and drops invisible-only summaries', () => {
    const withLoneSurrogate = `Working \uD800 on step 2`
    const cleaned = sanitizeCheckpointSummary(withLoneSurrogate)

    expect(cleaned.toWellFormed()).toBe(cleaned)
    expect(sanitizeCheckpointSummary('\u200B\u2060\uFEFF\u202E\u200E\u200F   ')).toBe('')
  })

  test('normalizes valid checkpoints and rejects malformed ones', () => {
    const at = new Date('2026-12-16T15:30:00.000Z')

    expect(
      normalizeSessionCheckpoint({
        status: 'waiting',
        summary: 'Waiting\nfor\treview',
        updatedAt: at.toISOString(),
      }),
    ).toEqual({
      status: 'waiting',
      summary: 'Waiting for review',
      updatedAt: at,
    })

    expect(
      serializeSessionCheckpoint({ status: 'done', summary: 'All green', updatedAt: at }),
    ).toEqual({
      status: 'done',
      summary: 'All green',
      updatedAt: at.toISOString(),
    })

    expect(normalizeSessionCheckpoint(null)).toBeNull()
    expect(
      normalizeSessionCheckpoint({ status: 'unknown', summary: 'x', updatedAt: at }),
    ).toBeNull()
    expect(
      normalizeSessionCheckpoint({
        status: 'working',
        summary: '\r\n\t\u0000\u200B',
        updatedAt: at,
      }),
    ).toBeNull()
    expect(
      normalizeSessionCheckpoint({ status: 'working', summary: 'ok', updatedAt: 'not-a-date' }),
    ).toBeNull()
  })
})

describe('update_session_checkpoint tool authorization and active-turn enforcement', () => {
  test('updates only the current session with active turnKey, turnOrigin and owner scope', async () => {
    const now = new Date('2026-12-16T16:00:00.000Z')
    const calls: { filter: unknown; update: unknown }[] = []
    const module = sessionCheckpointToolModule({
      now: () => now,
      conversations: {
        updateOne: (filter, update) => {
          calls.push({ filter, update })

          return Promise.resolve({ matchedCount: 1, modifiedCount: 1 }) as never
        },
      },
    })
    const handler = module.handlers(
      makeContext({
        userId: 'participant-2',
        conversationOwnerUserId: 'owner-1',
        sessionId: 'session-current',
        teamId: 'team-9',
        turnKey: 'turn-trigger-7',
        turnOrigin: 'trigger',
      }),
    )[SESSION_CHECKPOINT_TOOL]!

    const result = await handler({
      label: 'Recording progress checkpoint',
      status: 'working',
      summary: 'Running\nmigration\tstep 2\u0007',
    })

    expect(result.isError).toBeUndefined()
    expect(parseToolText(result)).toEqual({
      sessionId: 'session-current',
      checkpoint: {
        status: 'working',
        summary: 'Running migration step 2',
        updatedAt: now.toISOString(),
      },
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual({
      filter: {
        sessionId: 'session-current',
        teamId: 'team-9',
        userId: 'owner-1',
        'claudeCodePreviewContext.activeTurnKey': 'turn-trigger-7',
        'claudeCodePreviewContext.activeTurnOrigin': 'trigger',
        archivedAt: { $exists: false },
        kind: { $ne: 'channel' },
      },
      update: {
        $set: {
          checkpoint: {
            status: 'working',
            summary: 'Running migration step 2',
            updatedAt: now,
          },
        },
      },
    })
  })

  test('refuses checkpoint updates without an active turn or after the turn has ended', async () => {
    let activeTurnKey: string | undefined = 'turn-live-1'
    let activeTurnOrigin: 'user' | 'trigger' | undefined = 'user'
    let dbAttempts = 0
    const deps = {
      conversations: {
        updateOne: (filter: Record<string, unknown>) => {
          dbAttempts += 1
          const matched =
            filter['claudeCodePreviewContext.activeTurnKey'] === activeTurnKey &&
            filter['claudeCodePreviewContext.activeTurnOrigin'] === activeTurnOrigin

          return Promise.resolve({
            matchedCount: matched ? 1 : 0,
            modifiedCount: matched ? 1 : 0,
          }) as never
        },
      },
    }

    // Missing turnKey (after clearConversationPreviewTurn) is refused before touching DB.
    const noTurnKey = await updateSessionCheckpoint(
      makeContext({ turnKey: undefined, turnOrigin: undefined }),
      { status: 'working', summary: 'Late write' },
      deps,
    )

    expect(noTurnKey.isError).toBe(true)

    const noOrigin = await updateSessionCheckpoint(
      makeContext({ turnKey: 'turn-live-1', turnOrigin: undefined }),
      { status: 'working', summary: 'Origin missing' },
      deps,
    )

    expect(noOrigin.isError).toBe(true)
    expect(dbAttempts).toBe(0)

    // Active turn succeeds.
    const duringTurn = await updateSessionCheckpoint(
      makeContext({ turnKey: 'turn-live-1', turnOrigin: 'user' }),
      { status: 'working', summary: 'In flight' },
      deps,
    )

    expect(duringTurn.isError).toBeUndefined()

    // Turn ends (clearConversationPreviewTurn unsets activeTurnKey/activeTurnOrigin):
    // even a racing call holding the old turnKey fails the DB filter.
    activeTurnKey = undefined
    activeTurnOrigin = undefined
    const afterTurnEnd = await updateSessionCheckpoint(
      makeContext({ turnKey: 'turn-live-1', turnOrigin: 'user' }),
      { status: 'done', summary: 'After turn ended' },
      deps,
    )

    expect(afterTurnEnd.isError).toBe(true)
  })

  test('rejects attempts to target another session or pass unknown fields', async () => {
    let called = 0
    const deps = {
      conversations: {
        updateOne: () => {
          called += 1

          return Promise.resolve({ matchedCount: 1, modifiedCount: 1 }) as never
        },
      },
    }

    const withForeignSession = await updateSessionCheckpoint(
      makeContext(),
      {
        status: 'working',
        summary: 'Trying to overwrite another session',
        sessionId: 'session-other',
      },
      deps,
    )

    expect(withForeignSession.isError).toBe(true)

    const withConversationId = await updateSessionCheckpoint(
      makeContext(),
      {
        status: 'working',
        summary: 'Trying to pass conversationId',
        conversationId: 'session-other',
      },
      deps,
    )

    expect(withConversationId.isError).toBe(true)
    expect(called).toBe(0)
  })

  test('rejects invalid status, invisible/control-only summary, and oversized payloads', async () => {
    let called = 0
    const deps = {
      conversations: {
        updateOne: () => {
          called += 1

          return Promise.resolve({ matchedCount: 1, modifiedCount: 1 }) as never
        },
      },
    }

    const invalidStatus = await updateSessionCheckpoint(
      makeContext(),
      { status: 'paused', summary: 'Waiting' },
      deps,
    )

    expect(invalidStatus.isError).toBe(true)

    const invisibleOnly = await updateSessionCheckpoint(
      makeContext(),
      { status: 'blocked', summary: '\u0000\u0007\u200B\u2060\u202E\uFEFF\r\n\t   ' },
      deps,
    )

    expect(invisibleOnly.isError).toBe(true)

    const tooLong = await updateSessionCheckpoint(
      makeContext(),
      {
        status: 'working',
        summary: 'x'.repeat(SESSION_CHECKPOINT_MAX_RAW_SUMMARY_LENGTH + 1),
      },
      deps,
    )

    expect(tooLong.isError).toBe(true)
    expect(called).toBe(0)
  })

  test('rejects disallowed turn origins and unmatched sessions', async () => {
    let called = 0

    const badOrigin = await updateSessionCheckpoint(
      makeContext({ turnOrigin: 'unknown' as never }),
      { status: 'working', summary: 'Should fail' },
      {
        conversations: {
          updateOne: () => {
            called += 1

            return Promise.resolve({ matchedCount: 1, modifiedCount: 1 }) as never
          },
        },
      },
    )

    expect(badOrigin.isError).toBe(true)
    expect(called).toBe(0)

    const notFound = await updateSessionCheckpoint(
      makeContext(),
      { status: 'done', summary: 'Finished' },
      {
        conversations: {
          updateOne: () => Promise.resolve({ matchedCount: 0, modifiedCount: 0 }) as never,
        },
      },
    )

    expect(notFound.isError).toBe(true)
  })
})

describe('checkpoint serialization in conversation listings and details', () => {
  test('exposes normalized ISO checkpoint in listRow and detail doc, and omits when absent', () => {
    const at = new Date('2026-12-16T17:45:00.000Z')
    const withCheckpoint = listRow(
      serializeConversationDoc({
        _id: 'mongo-id',
        sessionId: 'sess-1',
        title: 'Deploy check',
        checkpoint: {
          status: 'blocked',
          summary: 'Waiting on\nDB migration\tapproval',
          updatedAt: at,
        },
      }),
    )

    expect(withCheckpoint.checkpoint).toEqual({
      status: 'blocked',
      summary: 'Waiting on DB migration approval',
      updatedAt: at.toISOString(),
    })

    const withoutCheckpoint = listRow(
      serializeConversationDoc({
        _id: 'mongo-id-2',
        sessionId: 'sess-2',
        title: 'Legacy chat',
      }),
    )

    expect('checkpoint' in withoutCheckpoint).toBe(false)
  })

  test('includes checkpoint in agent conversationSummary when present and omits when absent', () => {
    const at = new Date('2026-12-16T18:00:00.000Z')
    const base = {
      sessionId: 'sess-1',
      title: 'Subagent task',
      createdAt: at,
      lastActiveAt: at,
      messageCount: 3,
      userId: 'user-1',
    }

    expect(
      conversationSummary(
        {
          ...base,
          checkpoint: { status: 'working', summary: 'Building release', updatedAt: at },
        },
        'user-1',
        'sess-parent',
      ),
    ).toMatchObject({
      session_id: 'sess-1',
      checkpoint: {
        status: 'working',
        summary: 'Building release',
        updatedAt: at.toISOString(),
      },
    })

    expect('checkpoint' in conversationSummary(base, 'user-1', 'sess-parent')).toBe(false)
  })
})
