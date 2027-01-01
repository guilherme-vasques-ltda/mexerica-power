import assert from 'node:assert/strict'
import test from 'node:test'

import { readCapabilities } from '../../../shared/mexerica/bot-bridge-capabilities.ts'
import { bridgeRequest } from '../../../shared/mexerica/bot-bridge.ts'
import { parseFile } from '../files/contract.ts'

const team = '0'.repeat(24)
const op = {
  kind: 'capy-save-file',
  revision: 'a'.repeat(64),
  captain: 'jam_example',
  projectId: null,
  message: 'msg_1',
  file: 'file_1',
  folder: '',
  expected: { name: 'Report.pdf', size: 3 },
}

test('saving a Captain file is offered only when the server says so', () => {
  assert.equal(readCapabilities({ personalCapy: 3 }).capyFiles, undefined)
  assert.equal(readCapabilities({ capyFiles: true }).capyFiles, undefined)
  assert.equal(readCapabilities({ capyFiles: 1 }).capyFiles, 1)
})

test('only the known fields of a save leave the app', () => {
  assert.deepEqual(bridgeRequest(team, { ...op, url: 'https://elsewhere.invalid' }).body, op)
  for (const change of [
    { file: '../x' },
    { folder: 1 },
    { expected: { name: 'x', size: '3' } },
    { before: 'a'.repeat(13), after: 'b'.repeat(13) },
  ])
    assert.throws(() => bridgeRequest(team, { ...op, ...change }))
})

test('a saved file keeps its origin and an older answer has none', () => {
  const file = {
    id: 'f',
    folder: '',
    name: 'a',
    size: 1,
    createdAt: 'x',
    updatedAt: 'x',
    origin: 'capy',
  }
  const capy = { captainId: 'jam_example', captainName: 'Orchard', version: 'v1' }

  assert.deepEqual(parseFile({ ...file, capy: { ...capy, delivery: 'k' } })?.capy, capy)
  assert.equal(parseFile(file)?.capy, undefined)
})
