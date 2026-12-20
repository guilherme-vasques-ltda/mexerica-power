import assert from 'node:assert/strict'
import test from 'node:test'

import { extractContactHintFromNotes, mergeEmptyPersonFields } from './people-enrich.ts'

test('fills only empty fields and never overwrites user-entered details', () => {
  const result = mergeEmptyPersonFields(
    {
      name: 'Ana Costa',
      relation: 'clients',
      notes: 'Already has context',
      contact: '',
      dates: [{ id: '1', label: 'Birthday', month: 5, day: 10, year: null }],
      routines: [],
    },
    {
      relation: 'work',
      contact: 'ana@alfa.com',
      notes: 'Should not replace existing notes',
      dates: [
        { id: '2', label: 'birthday', month: 5, day: 10, year: null },
        { id: '3', label: 'Renewal', month: 1, day: 15, year: 2027 },
      ],
    },
  )

  assert.equal(result.fields.relation, 'clients')
  assert.equal(result.fields.notes, 'Already has context')
  assert.equal(result.fields.contact, 'ana@alfa.com')
  assert.equal(result.fields.dates.length, 2)
  assert.deepEqual(result.filledKeys, ['contact', 'dates'])
})

test('extracts a matching email address hint from saved meeting notes', () => {
  const hint = extractContactHintFromNotes('Ana Costa', [
    'Meeting with Lucas (lucas@other.com) about billing.',
    'Follow-up with Ana Costa — send summary to ana.costa@alfa.com before Friday.',
  ])

  assert.equal(hint, 'ana.costa@alfa.com')
  assert.equal(extractContactHintFromNotes('Pedro', ['Unrelated note with x@y.com']), undefined)
})

test('rejects substring false positives and handles accented names', () => {
  assert.equal(
    extractContactHintFromNotes('Ana', ['Banana prices with mariana@alfa.com']),
    undefined,
  )
  assert.equal(
    extractContactHintFromNotes('João José', ['Call with Joao Jose (joao.jose@empresa.com)']),
    'joao.jose@empresa.com',
  )
})
