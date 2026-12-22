import assert from 'node:assert/strict'
import { test } from 'node:test'

import { latestFailedPart } from './turnRetry.ts'

import type { Message } from './model.ts'
import type { TurnInterruptedPart } from './parts.ts'

const asked = (text: string): Message => ({
  id: 'u',
  role: 'user',
  parts: [{ type: 'text', text }],
})
const failed = (reason: TurnInterruptedPart['reason']): Message => ({
  id: 'a',
  role: 'assistant',
  parts: [
    { type: 'text', text: 'partial' },
    { type: 'turn-interrupted', id: 'i', reason, message: 'boom', createdAt: '' },
  ],
})

test('a failed or timed-out latest turn offers to refresh on its own line', () => {
  for (const reason of ['error', 'timeout'] as const) {
    assert.equal(latestFailedPart([asked('fix it'), failed(reason)]), 'i')
  }
})

test('a stopped, finished or earlier turn offers nothing', () => {
  const answered: Message = { id: 'a', role: 'assistant', parts: [{ type: 'text', text: 'done' }] }

  assert.equal(latestFailedPart([asked('fix it'), failed('cancelled')]), undefined)
  assert.equal(latestFailedPart([asked('fix it'), answered]), undefined)
  assert.equal(latestFailedPart([asked('one'), failed('error'), asked('two'), answered]), undefined)
  assert.equal(latestFailedPart([asked('pending')]), undefined)
})

test('refresh exposes only the failure line, not text or attachments to resend', () => {
  const withFile: Message = {
    id: 'u',
    role: 'user',
    parts: [
      { type: 'text', text: 'summarize the attached report' },
      { type: 'local-file', path: '/Users/me/Documents/report.pdf' },
    ],
  }

  assert.equal(latestFailedPart([withFile, failed('error')]), 'i')
})

test('the refresh action exposes no prompt or sender in a shared chat', () => {
  const theirs: Message = {
    ...asked('their prompt'),
    metadata: {
      version: 1,
      sender: { type: 'user', id: 'teammate', displayName: 'Teammate' },
      source: 'nuphos',
      sentAt: '',
    } as Message['metadata'],
  }

  assert.equal(latestFailedPart([theirs, failed('error')]), 'i')
})

test('mentions never travel as input to the refresh action', () => {
  const mentions = [{ id: 'alex-chen', displayName: 'Alex Chen' }]
  const mentioned: Message = {
    ...asked('@Alex Chen please check'),
    metadata: {
      version: 1,
      sender: { type: 'user', id: 'me', displayName: 'Me' },
      source: 'nuphos',
      sentAt: '',
      mentions,
    } as Message['metadata'],
  }

  assert.equal(latestFailedPart([mentioned, failed('error')]), 'i')
  assert.equal(latestFailedPart([asked('plain'), failed('error')]), 'i')
})
