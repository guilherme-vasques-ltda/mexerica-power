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

test('a save waiting for the person reads as a suggestion, with only a create or an edit', () => {
  const name = 'mcp__nuphos-tools__personal_person_create'
  const proposed = {
    area: 'people',
    title: 'Diego',
    open,
    reason: 'autosave_off',
    op: { kind: 'person.create', id, fields: { name: 'Diego', relation: '', notes: '' } },
  }

  assert.deepEqual(readCreatedItem(name, { proposed }), {
    area: 'people',
    title: 'Diego',
    open,
    pending: true,
    proposal: { op: proposed.op },
  })
  for (const op of [
    { ...proposed.op, kind: 'person.delete' },
    { ...proposed.op, kind: 'note.create' },
    { ...proposed.op, id: 'x' },
    { kind: 'person.edit', id, fields: {} },
    { ...proposed.op, fields: undefined },
  ])
    assert.equal(readCreatedItem(name, { proposed: { ...proposed, op } }), null)
  assert.equal(readCreatedItem(name, { proposed: { ...proposed, open: undefined } }), null)
})

test('an update that saved what it added carries the replacement that waits for the person', () => {
  const name = 'mcp__nuphos-tools__personal_person_update'
  const updated = { area: 'people', title: 'Carla Dias', open, undo: { id, rev: 2, fields: {} } }
  const op = { kind: 'person.edit', id, baseRev: 3, fields: { name: 'Carla Dias' } }
  const changes = [{ field: 'contact', from: '(11) 91111-2222', to: '(11) 93333-4444' }]
  const item = readCreatedItem(name, {
    structuredContent: { updated, proposed: { ...updated, reason: 'replaces', op, changes } },
  })

  assert.deepEqual(item?.proposal, { op, changes })
  assert.equal(item?.pending, undefined)
  assert.deepEqual(item?.undo, { id, rev: 2, fields: {} })
  assert.deepEqual(readCreatedItem(name, { proposed: { ...updated, op, changes } }), {
    area: 'people',
    title: 'Carla Dias',
    open,
    updated: true,
    pending: true,
    proposal: { op, changes },
  })
})
