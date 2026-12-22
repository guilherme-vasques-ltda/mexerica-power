// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { transcriptTurnDiagnostics } from '@/lib/agent/db/transcript-diagnostics'
import { buildDeviceExecAuditEntry } from '@/lib/agent/devices/audit'
import { captureToolIntent, captureToolResult } from '@/lib/agent/journal-capture/events'
import { turnDiagnosticsSchema } from '@/lib/agent/turn-diagnostics-schema'
import { redactStreamedUpdates } from '@/lib/claude-code-preview/streamed-token-redaction'
import { sanitizeProperties } from '@/lib/observability-sanitize'
import { HIDDEN } from '@/lib/secrets/hidden-chars.fixture'

import { redactReportText } from '../redaction'

import type { JournalContext } from '@/lib/agent/journal-capture/events'
import type { OpenAbSessionUpdate } from '@/lib/claude-code-preview/openab-acp-updates'

const HEAD = 'ghp_AbCdEfGh'
const TAIL = 'IjKlMnOpQrStUvWxYz0123456789'
const ORDINARY = 'Olá 👩‍💻 ação e café: می‌خواهم ❤️ fim'
const at = '2026-12-22T12:00:00.000Z'

async function journaled(value: string): Promise<string> {
  const payloads: unknown[] = []
  const ctx: JournalContext = {
    actor: { userId: 'user-1', teamId: 'team-1' },
    base: { conversationId: 'conv-1', requestId: 'req-1' },
    collection: () => Promise.reject(new Error('unused')),
    append: async (_type, payload) => payloads.push(payload),
    appendOpen: async (_type, payload) => {
      payloads.push(payload)
    },
    authorization: async () => null,
  }

  await captureToolIntent(ctx, {
    toolName: 'read_file',
    toolCallId: 'call-1',
    input: { note: value },
  })
  await captureToolResult(ctx, {
    toolName: 'read_file',
    toolCallId: 'call-1',
    success: true,
    output: { note: value },
    durationMs: 1,
  })
  expect(payloads).toHaveLength(2)
  for (const payload of payloads)
    expect(JSON.stringify(payload)).toContain(value === ORDINARY ? ORDINARY : '[REDACTED:')

  return JSON.stringify(payloads)
}

function streamed(value: string): string {
  const updates: OpenAbSessionUpdate[] = []
  const stream = redactStreamedUpdates((update) => updates.push(update))

  stream.deliver({
    kind: 'agent',
    update: { kind: 'tool', id: 'tool-1', title: value },
  } as unknown as OpenAbSessionUpdate)
  stream.flush()

  return JSON.stringify(updates)
}

const PATHS: Record<string, (value: string) => Promise<string> | string> = {
  'computer command audit': async (value) =>
    (
      await buildDeviceExecAuditEntry({
        ownerUserId: 'u1',
        deviceId: 'd1',
        actorUserId: 'u1',
        conversationOwnerUserId: 'u1',
        origin: 'user',
        teamId: 't1',
        sessionId: 's1',
        command: value,
        requestedAt: new Date(at),
        finishedAt: new Date(at),
        outcome: 'ok',
      })
    ).command,
  'activity journal': journaled,
  'turn diagnostics record': async (value) =>
    JSON.stringify(
      await turnDiagnosticsSchema.parseAsync({
        streamId: 'run',
        startedAt: at,
        endedAt: at,
        elapsedMs: 0,
        source: 'runtime',
        error: value,
      }),
    ),
  'interrupted turn message': async (value) =>
    JSON.stringify(
      await transcriptTurnDiagnostics({
        index: 1,
        role: 'assistant',
        parts: [{ type: 'turn-interrupted', reason: 'error', message: value }],
      }),
    ),
  'server log line': (value) => JSON.stringify(sanitizeProperties({ detail: value })),
  'live tool output': streamed,
  'error report': redactReportText,
}

describe('text with invisible characters on every recorded path', () => {
  for (const [name, record] of Object.entries(PATHS)) {
    test(`${name}: a split synthetic token is masked`, async () => {
      for (const character of Object.values(HIDDEN)) {
        const recorded = await record(`before ${HEAD}${character}${TAIL} after`)

        expect(recorded).toContain('[REDACTED')
        expect(recorded).not.toContain(HEAD)
        expect(recorded).not.toContain(TAIL)
      }
    })

    test(`${name}: ordinary text is kept as written`, async () => {
      expect(await record(ORDINARY)).toContain(ORDINARY)
    })
  }
})
