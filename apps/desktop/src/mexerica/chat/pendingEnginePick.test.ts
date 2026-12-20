import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import {
  ENGINE_PICK_TTL_MS,
  heldEnginePick,
  holdEnginePick,
  nextEnginePick,
  resetEnginePicksForTest,
} from './pendingEnginePick.ts'

import type { SessionConfigState } from '../../api/session-config-types'

const settings = (model: string, effort: string): SessionConfigState => ({
  status: 'ready',
  options: [
    {
      id: 'model',
      name: 'Model',
      kind: 'model',
      currentValue: model,
      options: [
        { value: 'luna', name: 'Luna' },
        { value: 'vega', name: 'Vega' },
      ],
    },
    {
      id: 'effort',
      name: 'Effort',
      kind: 'effort',
      currentValue: effort,
      options: [
        { value: 'low', name: 'Low' },
        { value: 'high', name: 'High' },
      ],
    },
  ],
})

beforeEach(() => resetEnginePicksForTest())

test('the held model is set first, then the effort, once the chat runs on that runtime', () => {
  holdEnginePick('chat', 'claude-laptop', { model: 'vega', effort: 'high' }, 0)

  assert.equal(nextEnginePick('chat', 'codex-laptop', settings('luna', 'low'), 1), undefined)
  assert.deepEqual(nextEnginePick('chat', 'claude-laptop', settings('luna', 'low'), 1), {
    configId: 'model',
    value: 'vega',
  })
  assert.deepEqual(nextEnginePick('chat', 'claude-laptop', settings('vega', 'low'), 2), {
    configId: 'effort',
    value: 'high',
  })
  assert.equal(nextEnginePick('chat', 'claude-laptop', settings('vega', 'high'), 3), undefined)
  assert.equal(heldEnginePick('chat'), undefined)
})

test('a value the settings do not list yet waits, as they may still be the old engine', () => {
  holdEnginePick('chat', 'claude-laptop', { model: 'orion' }, 0)
  const stale = settings('luna', 'low')

  assert.equal(nextEnginePick('chat', 'claude-laptop', stale, 1), undefined)
  assert.ok(heldEnginePick('chat'))
  stale.options[0]!.options.push({ value: 'orion', name: 'Orion' })
  assert.deepEqual(nextEnginePick('chat', 'claude-laptop', stale, 2), {
    configId: 'model',
    value: 'orion',
  })
})

test('a value already running is not set again', () => {
  holdEnginePick('chat', 'claude-laptop', { model: 'luna', effort: 'low' }, 0)

  assert.equal(nextEnginePick('chat', 'claude-laptop', settings('luna', 'low'), 1), undefined)
  assert.equal(heldEnginePick('chat'), undefined)
})

test('a move that never happens drops its pick after a while', () => {
  holdEnginePick('chat', 'claude-laptop', { model: 'vega' }, 0)

  assert.equal(
    nextEnginePick('chat', 'claude-laptop', settings('luna', 'low'), ENGINE_PICK_TTL_MS + 1),
    undefined,
  )
  assert.equal(heldEnginePick('chat'), undefined)
})

test('settings not ready yet, or another chat, take nothing', () => {
  holdEnginePick('chat', 'claude-laptop', { model: 'vega' }, 0)

  assert.equal(
    nextEnginePick('chat', 'claude-laptop', { status: 'offline', options: [] }, 1),
    undefined,
  )
  assert.equal(nextEnginePick('other', 'claude-laptop', settings('luna', 'low'), 1), undefined)
  assert.ok(heldEnginePick('chat'))
})
