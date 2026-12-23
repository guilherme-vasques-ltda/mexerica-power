import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import { OpenAbConnectionLostError } from '@/lib/claude-code-preview/openab-acp-errors'
import { AppError } from '@/lib/errors'

import { REPLY_FAILURE_REASONS, failureReason, isFailureReason, replyFailureReason } from './reason'

describe('the reason code of a failed reply', () => {
  test.each([
    ['No endpoints found that support tool use. Try another model.', 'tools'],
    ['HTTP 429 Too Many Requests', 'usage'],
    [
      "Internal error: Prompt tokens limit exceeded: 42000 > 12000. To increase, visit https://openrouter.ai/workspaces/example-workspace/keys/0123456789abcdef and adjust the key's total limit",
      'usage',
    ],
    ['401 Unauthorized: invalid api key sk-not-a-real-key', 'auth'],
    ['403 Forbidden', 'auth'],
    ['The request timed out', 'timeout'],
    ['no model output for 180s', 'timeout'],
    ['no turn progress for 600s', 'timeout'],
    ['Could not validate the effective OpenCode configuration', 'opencode_config'],
    ["The app on the bot's computer needs an update", 'opencode_config'],
    ['This model does not support chat. Choose another model.', 'chat_model_incompatible'],
    [
      'Internal error: No model chosen: connect an AI or choose a model for this Bot before the first message.',
      'no_model',
    ],
    [
      '**Internal Error** (code: -32603)\nInternal error: No model chosen: connect an AI or choose a model for this Bot before the first message.',
      'no_model',
    ],
    ['Thread run failed; inspect the target conversation.', 'unknown'],
  ] as const)('%s is %s', (message, reason) => {
    expect(replyFailureReason(new Error(message))).toBe(reason)
  })

  test("the server's own cause wins over the words", () => {
    expect(replyFailureReason(new AppError(409, 'runtime_offline', 'timeout 429'))).toBe('offline')
    expect(replyFailureReason(new AppError(409, 'runtime_login_required', 'Sign in.'))).toBe('auth')
    expect(replyFailureReason(new AppError(503, 'local_runtime_unavailable', 'x'))).toBe('offline')
  })

  test('reads the cause chain, and anything that is not an error is unknown', () => {
    expect(replyFailureReason(new Error('Wake failed', { cause: new Error('rate limit') }))).toBe(
      'usage',
    )
    expect(replyFailureReason(new OpenAbConnectionLostError('socket closed'))).toBe('unknown')
    expect(replyFailureReason(undefined)).toBe('unknown')
    expect(replyFailureReason({ message: '429' })).toBe('unknown')
  })

  test('only a known code is a code', () => {
    expect(REPLY_FAILURE_REASONS.every(isFailureReason)).toBe(true)
    expect(isFailureReason('its Claude Code sign-in is no longer valid.')).toBe(false)
    expect(isFailureReason(undefined)).toBe(false)
    expect(failureReason('', { reason: 'timeout' })).toBe('timeout')
  })
})

/** The rules as written in a file: its patterns, its causes and how it decides. */
function rules(source: string) {
  const block = (start: string, end: string) => {
    const from = source.indexOf(start)

    return source.slice(from, source.indexOf(end, from)).replace(/\s+/g, ' ')
  }

  return {
    patterns: block('const PATTERNS', '\n]\n'),
    causes: block('const CAUSES', '\n}\n'),
    decision: block('export function failureReason', '\n}\n'),
  }
}

const desktop = join(import.meta.dir, '../../../../desktop/src/mexerica/turn-failure/reason.ts')

// A backend checked out alone has no Desktop to compare with.
test.skipIf(!existsSync(desktop))("the rules are the Desktop's, word for word", () => {
  const theirs = readFileSync(desktop, 'utf8')
  const codes = /type FailureReason =([\s\S]*?)\n\n/.exec(theirs)?.[1] ?? ''

  expect(new Set([...codes.matchAll(/'([a-z_]+)'/g)].map((found) => found[1]))).toEqual(
    new Set<string | undefined>(REPLY_FAILURE_REASONS),
  )
  expect(rules(readFileSync(join(import.meta.dir, 'reason.ts'), 'utf8'))).toEqual(rules(theirs))
})
