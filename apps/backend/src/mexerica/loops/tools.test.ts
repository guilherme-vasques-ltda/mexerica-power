import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import {
  loopToolModule,
  loopView,
  LIST_TOOL,
  REPORT_TOOL,
  RESOLVE_TOOL,
  SCHEDULE_TOOL,
} from './tools'

import type { Loop } from './store'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx: PreviewToolContext = {
  userId: 'u1',
  teamId: 't1',
  sessionId: 's1',
  locale: 'pt-BR',
}

const names = (module: ReturnType<typeof loopToolModule>) =>
  module.definitions.map((definition) => (definition as { name: string }).name)

describe('loop tools', () => {
  test('declares schedule, list, report and resolve while Loops are on', () => {
    expect(names(loopToolModule(true))).toEqual([
      SCHEDULE_TOOL,
      LIST_TOOL,
      REPORT_TOOL,
      RESOLVE_TOOL,
    ])
    expect(Object.keys(loopToolModule(true).handlers(ctx))).toEqual([
      SCHEDULE_TOOL,
      LIST_TOOL,
      REPORT_TOOL,
      RESOLVE_TOOL,
    ])
  })

  test('declares nothing, and has no handler, while Loops are off', () => {
    const module = loopToolModule(false)

    expect(module.definitions).toHaveLength(0)
    expect(Object.keys(module.handlers(ctx))).toHaveLength(0)
  })

  test('a check or automation turn cannot start more loops', async () => {
    const handlers = loopToolModule(true).handlers({ ...ctx, turnOrigin: 'trigger' })
    const result = (await handlers[SCHEDULE_TOOL]!({ reason: 'r', check: 'c' })) as {
      isError?: boolean
      content: { text: string }[]
    }

    expect(result.isError).toBe(true)
    expect(result.content[0]!.text).toContain('already retried on its own')
  })

  test('refuses arguments outside the limits before touching storage', async () => {
    const handlers = loopToolModule(true).handlers(ctx)
    const tooSoon = (await handlers[SCHEDULE_TOOL]!({ reason: 'r', check: 'c', inMinutes: 1 })) as {
      isError?: boolean
    }
    const badOutcome = (await handlers[RESOLVE_TOOL]!({ loopId: 'x', outcome: 'maybe' })) as {
      isError?: boolean
    }

    expect(tooSoon.isError).toBe(true)
    expect(badOutcome.isError).toBe(true)
  })

  test('the Bot reads no person ids and no token counts', () => {
    const loop: Loop = {
      _id: new ObjectId(),
      userId: 'u1',
      teamId: 't1',
      sessionId: 's1',
      requestedBy: 'u2',
      reason: 'merge',
      check: 'merged?',
      status: 'active',
      maxChecks: 8,
      checks: 3,
      deadlineAt: new Date('2026-12-24T00:00:00Z'),
      nextCheckAt: new Date('2026-12-18T00:00:00Z'),
      wakes: [],
      tokens: 1234,
      createdAt: new Date(),
      updatedAt: new Date(),
    }
    const view = loopView(loop)

    expect(JSON.stringify(view)).not.toContain('u1')
    expect(JSON.stringify(view)).not.toContain('u2')
    expect(view).not.toHaveProperty('tokens')
    expect(view.manyChecksWithoutResult).toBe(true)
    expect(view.nextCheckAt).toBe('2026-12-18T00:00:00.000Z')
  })
})
