import assert from 'node:assert/strict'
import { test } from 'node:test'

import { applyEdit, groupBots, nameProblem, rootSessionIds } from './sections.ts'
import { parseSnapshot, saveEdit, SectionsConflict } from './sectionsIo.ts'

import type { BotSection, BotSectionsSnapshot } from './sections.ts'
import type { SectionsIo } from './sectionsIo.ts'

const section = (id: string, sessionIds: string[] = [], extra: Partial<BotSection> = {}) => ({
  id,
  name: id.toUpperCase(),
  collapsed: false,
  sessionIds,
  ...extra,
})
const snapshot = (sections: BotSection[], revision = 1): BotSectionsSnapshot => ({
  sections,
  revision,
  updatedAt: null,
})

test('a Bot is in one Session at most, and moving it takes it out of the other', () => {
  const sections = [section('a', ['x', 'y']), section('b', ['z'])]
  const moved = applyEdit(sections, { kind: 'move', sessionId: 'x', sectionId: 'b' })

  assert.deepEqual(
    moved.map((entry) => entry.sessionIds),
    [['y'], ['z', 'x']],
  )
  assert.deepEqual(
    applyEdit(moved, { kind: 'move', sessionId: 'x', sectionId: null }).map((e) => e.sessionIds),
    [['y'], ['z']],
  )
})

test('an index counts the list as it was, with the Bot still in it', () => {
  const sections = [section('a', ['x', 'y', 'z'])]

  assert.deepEqual(
    applyEdit(sections, { kind: 'move', sessionId: 'x', sectionId: 'a', index: 2 })[0].sessionIds,
    ['y', 'x', 'z'],
  )
  assert.deepEqual(
    applyEdit(sections, { kind: 'move', sessionId: 'z', sectionId: 'a', index: 0 })[0].sessionIds,
    ['z', 'x', 'y'],
  )
})

test('a change naming a Session that is gone changes nothing', () => {
  const sections = [section('a', ['x'])]

  assert.equal(applyEdit(sections, { kind: 'rename', id: 'gone', name: 'N' })[0].name, 'A')
  assert.deepEqual(
    applyEdit(sections, { kind: 'move', sessionId: 'x', sectionId: 'gone' }),
    sections,
  )
  assert.deepEqual(
    applyEdit(sections, { kind: 'setCollapsed', id: 'gone', collapsed: true }),
    sections,
  )
  assert.deepEqual(applyEdit(sections, { kind: 'delete', id: 'gone' }), sections)
})

test('creating a Session with a Bot takes the Bot out of its old Session; the same id twice does nothing', () => {
  const sections = [section('a', ['x', 'y'])]
  const created = applyEdit(sections, {
    kind: 'create',
    id: 'n',
    name: 'New',
    sessionIds: ['x', 'x'],
  })

  assert.deepEqual(
    created.map((entry) => entry.sessionIds),
    [['y'], ['x']],
  )
  assert.deepEqual(
    applyEdit(created, { kind: 'create', id: 'n', name: 'Other', sessionIds: [] }),
    created,
  )
})

test('opening and closing and deleting change only their Session', () => {
  const sections = [section('a', ['x']), section('b', ['y'])]

  assert.deepEqual(
    applyEdit(sections, { kind: 'setCollapsed', id: 'b', collapsed: true }).map((e) => e.collapsed),
    [false, true],
  )
  assert.deepEqual(
    applyEdit(sections, { kind: 'delete', id: 'a' }).map((e) => e.id),
    ['b'],
  )
})

test('a name must be there, short and unique, as the server compares it', () => {
  const sections = [section('a', [], { name: 'Loja' })]

  assert.equal(nameProblem('   ', sections), 'empty')
  assert.equal(nameProblem('x'.repeat(41), sections), 'tooLong')
  assert.equal(nameProblem(' loja ', sections), 'duplicate')
  assert.equal(nameProblem('Loja', sections, 'a'), null)
  assert.equal(nameProblem('Clientes', sections), null)
})

type Row = { key: string; parentKey?: string }
const rows: Row[] = [
  { key: 'agent-session:a' },
  { key: 'agent-session:a1', parentKey: 'agent-session:a' },
  { key: 'agent-session:b' },
  { key: 'agent-session:c' },
  { key: 'agent-session:d1', parentKey: 'agent-session:gone' },
]

test('Bots group by Session in the Session’s order, a thread follows its Bot, the rest are in none', () => {
  const { groups, loose } = groupBots(rows, [section('s1', ['c', 'a', 'ghost']), section('s2', [])])

  assert.deepEqual(
    groups[0].items.map((row) => row.key),
    ['agent-session:c', 'agent-session:a', 'agent-session:a1'],
  )
  assert.equal(groups[0].count, 2)
  assert.deepEqual(groups[1].items, [])
  assert.deepEqual(
    loose.items.map((row) => row.key),
    ['agent-session:b', 'agent-session:d1'],
  )
  assert.equal(loose.count, 2)
})

test('an id a Session holds that is not among the rows is ignored, never fetched', () => {
  const { groups } = groupBots(rows, [section('s1', ['ghost', 'never-listed'])])

  assert.deepEqual(groups[0].items, [])
  assert.equal(groups[0].count, 0)
})

test('only rows at the top of the list can be placed', () => {
  assert.deepEqual([...rootSessionIds(rows)].sort(), ['b', 'c', 'a', 'd1'].sort())
})

const io = (script: {
  puts: (revision: number, sections: BotSection[]) => Promise<BotSectionsSnapshot>
  get?: () => Promise<BotSectionsSnapshot>
}): SectionsIo => ({
  put: script.puts,
  get: script.get ?? (() => Promise.reject(new Error('offline'))),
})

test('a save is made on the revision the change was made on', async () => {
  const calls: number[] = []
  const outcome = await saveEdit(
    { kind: 'rename', id: 'a', name: 'Novo' },
    snapshot([section('a')], 4),
    io({
      puts: (revision, sections) => {
        calls.push(revision)

        return Promise.resolve(snapshot(sections, revision + 1))
      },
    }),
  )

  assert.deepEqual(calls, [4])
  assert.equal(outcome.saved && outcome.snapshot.revision, 5)
})

test('another device saved first: the same change goes once more over their list', async () => {
  const theirs = snapshot([section('a'), section('b', ['x'])], 9)
  const puts: [number, string[]][] = []
  const outcome = await saveEdit(
    { kind: 'rename', id: 'a', name: 'Novo' },
    snapshot([section('a')], 4),
    io({
      puts: (revision, sections) => {
        puts.push([revision, sections.map((entry) => entry.name)])
        if (puts.length === 1) return Promise.reject(new SectionsConflict())

        return Promise.resolve(snapshot(sections, revision + 1))
      },
      get: () => Promise.resolve(theirs),
    }),
  )

  assert.deepEqual(puts, [
    [4, ['Novo']],
    [9, ['Novo', 'B']],
  ])
  assert.ok(outcome.saved)
})

test('a second conflict gives back the server’s list and says it conflicted', async () => {
  const theirs = snapshot([section('b')], 12)
  const outcome = await saveEdit(
    { kind: 'delete', id: 'a' },
    snapshot([section('a')], 4),
    io({
      puts: () => Promise.reject(new SectionsConflict(theirs)),
      get: () => Promise.resolve(theirs),
    }),
  )

  assert.deepEqual(outcome, { saved: false, snapshot: theirs, conflict: true })
})

test('any other failure puts the list back as it was', async () => {
  const before = snapshot([section('a')], 4)
  const outcome = await saveEdit(
    { kind: 'delete', id: 'a' },
    before,
    io({ puts: () => Promise.reject(new Error('down')) }),
  )

  assert.deepEqual(outcome, { saved: false, snapshot: before, conflict: false })
})

test('only the contract’s shape is read from the server', () => {
  assert.deepEqual(
    parseSnapshot({
      sections: [{ id: 'a', name: 'A', collapsed: true, sessionIds: ['x'] }],
      revision: 3,
      updatedAt: '2026-12-12T00:00:00.000Z',
    }),
    {
      sections: [{ id: 'a', name: 'A', collapsed: true, sessionIds: ['x'] }],
      revision: 3,
      updatedAt: '2026-12-12T00:00:00.000Z',
    },
  )
  assert.equal(parseSnapshot({ sections: [{ id: 'a' }], revision: 1 }), null)
  assert.equal(parseSnapshot({ sections: [], revision: -1 }), null)
  assert.equal(parseSnapshot(null), null)
  assert.equal(parseSnapshot({ sections: [], revision: 1 })?.updatedAt, null)
})
