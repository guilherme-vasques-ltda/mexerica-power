import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { test } from 'bun:test'

import { normalizePersistedPart } from '../../components/agent/panel/persistence'
import { toUiMessages } from '../../components/agent/panel/toUiMessages'
import {
  interruptedTurnSplitIndex,
  turnFoldSplitIndex,
} from '../../components/agent/panel/turnFold.ts'
import { foldedTurnLayout } from '../../components/agent/panel/toolRuns'

import { proofOf, proofRows, readProofPart } from './proof'

import type { Message } from '../../components/agent/panel/model'
import type { Part } from '../../components/agent/panel/parts'

// The part the server stores (run-proof.test.ts in the backend builds it from a turn's calls).
const stored = JSON.parse(
  readFileSync(new URL('../../../shared/mexerica/run-proof.fixture.json', import.meta.url), 'utf8'),
) as { type: string; data: Record<string, unknown> }
const proof = normalizePersistedPart(stored) as Part
const text: Part = { type: 'text', text: 'Pronto.' }
const tool: Part = {
  type: 'tool',
  toolCallId: 'c1',
  toolName: 'Write',
  state: 'output-available',
  input: {},
  output: 'ok',
}
const message = (parts: Part[]) => ({ id: 'a', role: 'assistant', parts }) as Message

test('contract: the stored receipt reads as rows, what went wrong first', () => {
  const found = proofOf(message([proof, text]))

  assert.ok(found)
  assert.deepEqual(
    proofRows(found).map(({ key, count, items }) => [key, count, items.map(({ name }) => name)]),
    [
      ['failed', 1, ['fora-do-ar.example']],
      ['saved', 1, ['precos.md']],
      ['pages', 2, ['exemplo.com.br', 'loja.example']],
    ],
  )
})

test('an older server sends none, and a newer or broken one never breaks the chat', () => {
  assert.equal(proofOf(message([text])), null)
  assert.equal(readProofPart({}), null)
  assert.equal(readProofPart({ data: { v: 9, failed: '3', items: 'x', read: null } }), null)
  const newer = readProofPart({
    data: {
      ...stored.data,
      v: 2,
      failed: 1,
      items: [{ state: 'failed', kind: 'teleport' }, { state: 'dreamt', kind: 'file' }, null],
    },
  })

  assert.deepEqual(newer?.data.items, [{ state: 'failed', kind: 'action' }])
})

test('two receipts on one reply tell nothing', () => {
  assert.equal(proofOf(message([proof, proof])), null)
})

test('the receipt never goes back with the next message', () => {
  assert.doesNotMatch(JSON.stringify(toUiMessages([message([proof, text])])), /proof|precos/u)
})

test('a turn folds the same with a receipt as without one', () => {
  const done = { streaming: false }

  assert.equal(turnFoldSplitIndex([proof, tool, text], done), 2)
  assert.deepEqual(foldedTurnLayout([proof, text], 0, 1), { planIndices: [], foldHasWork: false })
  assert.equal(interruptedTurnSplitIndex([proof, tool, text]), 2)
})
