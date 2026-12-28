import assert from 'node:assert/strict'
import test from 'node:test'

import { instructionExample } from './instructionExample.ts'

test('uses the latest unsaved name and sample time without interpreting the name as another field', () => {
  const result = instructionExample(
    ' Read {{ trigger.name }} at {{trigger.firedAt}}. ',
    ' Orders {{trigger.firedAt}} ',
  )

  assert.equal(
    result.map(({ text }) => text).join(''),
    'Read Orders {{trigger.firedAt}} at 2026-07-01T12:00:00.000Z.',
  )
  assert.equal(result.filter((part) => part.kind === 'value').length, 2)
  assert.deepEqual(instructionExample('  ', ''), [])
  assert.equal(instructionExample('{{trigger.name}}', '   ')[0].kind, 'missing')
})

test('mail contains only the event and identifiers, with no header or content', () => {
  const parts = instructionExample(
    '{{payload.message_id}} {{payload.thread_id}} {{payload.subject}} {{payload.sender_email}} {{payload.message_text}}',
    'Orders',
    'one',
  )

  assert.deepEqual(
    parts.filter((part) => part.kind === 'value').map((part) => part.text),
    ['M-482', 'T-482'],
  )
  assert.deepEqual(
    parts.filter((part) => part.kind === 'missing').map((part) => part.text),
    ['{{payload.subject}}', '{{payload.sender_email}}', '{{payload.message_text}}'],
  )
})

test('marks a singular code in a batch, without guessing the first or altering a literal', () => {
  const parts = instructionExample(
    '{{ payload.message_id }}{{payload.coalesced}}\n{{payload.deliveries.1.message_id}} {{payload.deliveries.3.message_id}}',
    'Orders',
    'many',
  )

  assert.deepEqual(
    parts.map(({ kind, text }) => [kind, text]),
    [
      ['missing', '{{ payload.message_id }}'],
      ['value', '3'],
      ['text', '\n'],
      ['value', 'M-483'],
      ['text', ' '],
      ['missing', '{{payload.deliveries.3.message_id}}'],
    ],
  )
  assert.equal(instructionExample('{{payload.message_id}}', 'Orders')[0].kind, 'missing')
  assert.equal(instructionExample('{{payload.message_id', 'Orders')[0].kind, 'text')
})

test('fills the same fields in instructions with emoji and non-Latin scripts', () => {
  const parts = instructionExample(
    '{{trigger.name}} • 🍊 確認 {{payload.message_id}}',
    'Feira',
    'one',
  )

  assert.equal(parts.map((part) => part.text).join(''), 'Feira • 🍊 確認 M-482')
})
