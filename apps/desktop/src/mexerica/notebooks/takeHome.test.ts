import assert from 'node:assert/strict'
import test from 'node:test'

import { takeHomeBots } from './takeHome.ts'

import type { NotebookTarget } from '../memory-center/contract.ts'

const targets: NotebookTarget[] = [
  { scope: 'channel', sessionId: 'room', title: 'Produto', canWrite: true },
  { scope: 'bot', sessionId: 'b1', title: 'Berga', canWrite: true },
  { scope: 'bot', sessionId: 'b2', title: 'Read only', canWrite: false },
]

test('offers the writable Bot notebooks for a channel the viewer can read', () => {
  assert.deepEqual(takeHomeBots({ targets, takeHome: true }, 'room'), [
    { sessionId: 'b1', title: 'Berga' },
  ])
})

test('offers nothing on a server that does not announce the feature', () => {
  assert.deepEqual(takeHomeBots({ targets }, 'room'), [])
  assert.deepEqual(takeHomeBots(undefined, 'room'), [])
})

test('offers nothing for a chat that is not one of the readable channels', () => {
  assert.deepEqual(takeHomeBots({ targets, takeHome: true }, 'bot-chat'), [])
})
