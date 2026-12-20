import { expect, test } from 'bun:test'

import { runtimeWork } from './policy'

import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'

const idle = {
  schemaVersion: 2,
  state: 'idle',
  phase: 'idle',
  actions: { send: true, cancel: false, steer: false, reply: false },
  label: 'Idle',
} satisfies SessionExecutionState

test('unknown execution is never taken as idle', () => {
  expect(runtimeWork(null)).toBe('unknown')
  expect(runtimeWork({ ...idle, state: 'disconnected' })).toBe('unknown')
  expect(runtimeWork({ ...idle, state: 'active' })).toBe('blocked')
  expect(runtimeWork({ ...idle, requestPending: true })).toBe('blocked')
})

test('idle does not override unfinished automation or an unsuccessful outcome', () => {
  expect(runtimeWork(idle)).toBe('clear')
  expect(
    runtimeWork({ ...idle, automation: { pending: ['monitor'], running: false, error: null } }),
  ).toBe('blocked')
  expect(
    runtimeWork({
      ...idle,
      tools: [
        {
          id: 'command',
          status: 'completed',
          terminal: { terminalId: 'terminal', status: 'exited', exit: { exitCode: 1 } },
        },
      ],
    }),
  ).toBe('blocked')
  expect(runtimeWork({ ...idle, lastOutcome: { result: { stopReason: 'end_turn' } } })).toBe(
    'clear',
  )
  expect(runtimeWork({ ...idle, lastOutcome: { result: { stopReason: 'max_tokens' } } })).toBe(
    'blocked',
  )
  expect(runtimeWork({ ...idle, lastOutcome: { error: 'unexpected' } })).toBe('blocked')
})
