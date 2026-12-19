import assert from 'node:assert/strict'
import test from 'node:test'

import { readCreatedItem } from './created-item.ts'

const id = '0b7c3f8e-2d4a-4f6b-9c1e-5a7d9e3b2c10'
const open = '/teams/team-1/people'

test('an updated contact reads as an update, with what undo needs', () => {
  const updated = {
    area: 'people',
    id,
    title: 'Ana Souza',
    open,
    undo: { id, rev: 4, fields: { name: 'Ana Souza', relation: 'cliente' } },
  }

  assert.deepEqual(
    readCreatedItem('mcp__nuphos-tools__personal_person_update', {
      structuredContent: { updated },
    }),
    { area: 'people', title: 'Ana Souza', updated: true, open, undo: updated.undo },
  )
  assert.equal(
    readCreatedItem('mcp__nuphos-tools__personal_person_update', { created: updated }),
    null,
  )
})

test('a new note carries its undo; a broken or missing undo is dropped, never guessed', () => {
  const created = {
    area: 'notes',
    title: 'Decisão',
    open: '/teams/team-1/notes',
    undo: { id, rev: 1 },
  }
  const name = 'mcp__nuphos-tools__personal_note_create'

  assert.deepEqual(readCreatedItem(name, { created }), {
    area: 'notes',
    title: 'Decisão',
    open: '/teams/team-1/notes',
    undo: { id, rev: 1 },
  })
  for (const undo of [{ id: 'x', rev: 1 }, { id, rev: 0 }, { id, rev: '1' }, null])
    assert.equal(readCreatedItem(name, { created: { ...created, undo } })?.undo, undefined)
  assert.equal(
    readCreatedItem('mcp__nuphos-tools__personal_note_update', {
      updated: { ...created, undo: { id, rev: 2 } },
    })?.undo,
    undefined,
  )
  assert.equal(readCreatedItem(name, { created: { ...created, open: undefined } })?.undo, undefined)
})

test('an older server without undo still shows the line', () => {
  assert.deepEqual(
    readCreatedItem('mcp__nuphos-tools__personal_person_create', {
      created: { area: 'people', title: 'Bruno', open },
    }),
    { area: 'people', title: 'Bruno', open },
  )
})
