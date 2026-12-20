import assert from 'node:assert/strict'
import test from 'node:test'

import { canonicalCategory, categoriesFor, categoryLabel, inCategory } from './categories.ts'

test('defaults are stored as keys, matched by key or by their shown name, accents ignored', () => {
  assert.equal(canonicalCategory('people', 'Colleague'), 'colleague')
  assert.equal(canonicalCategory('people', 'colleague'), 'colleague')
  assert.equal(canonicalCategory('people', '  Service providers '), 'providers')
  assert.equal(canonicalCategory('notes', 'remember'), 'remember')
  assert.equal(canonicalCategory('people', 'Vizinhos'), 'Vizinhos')
  assert.equal(canonicalCategory('people', '   '), '')
  assert.equal(categoryLabel('people', 'providers'), 'Service providers')
  assert.equal(categoryLabel('notes', 'Ideias'), 'Ideias')
})

test('the list shows every default in order, then the person own categories in use, with counts', () => {
  const people = categoriesFor('people', [
    'family',
    'Vizinhos',
    'Family',
    '',
    'Academia',
    'Vizinhos',
  ])

  assert.deepEqual(
    people.map(({ value, count, custom }) => [value, count, custom]),
    [
      ['family', 2, false],
      ['friend', 0, false],
      ['colleague', 0, false],
      ['work', 0, false],
      ['clients', 0, false],
      ['stakeholders', 0, false],
      ['providers', 0, false],
      ['Academia', 1, true],
      ['Vizinhos', 2, true],
    ],
  )
  assert.deepEqual(
    categoriesFor('notes', []).map(({ value }) => value),
    ['meetings', 'personal', 'work', 'remember', 'interesting'],
  )
})

test('filtering matches the canonical value; no filter keeps everything', () => {
  assert.equal(inCategory('people', 'Family', 'family'), true)
  assert.equal(inCategory('people', 'Vizinhos', 'family'), false)
  assert.equal(inCategory('notes', '', ''), true)
})
