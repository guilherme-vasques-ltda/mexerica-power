import assert from 'node:assert/strict'
import test from 'node:test'

import { deliverableMentionUrl, matchDeliverables, parseDeliverableLink } from './mention.ts'

const PROJECT = '11111111-1111-4111-8111-111111111111'
const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

const rows = [
  { id: ID, projectId: PROJECT, title: 'Plano da loja', kind: 'plan', folder: 'entrega' },
  {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    projectId: PROJECT,
    title: 'Revisão',
    kind: 'review',
    folder: '',
  },
] as const

test('a citation sends the address of the deliverable page, with ids only', () => {
  const url = new URL(deliverableMentionUrl('team-1', PROJECT, ID))

  assert.equal(url.pathname, `/teams/team-1/projects/${PROJECT}/deliverables/${ID}`)
  assert.equal(url.search, '')
})

test('the link parses back to the deliverable it names', () => {
  assert.deepEqual(parseDeliverableLink('team-1', ['projects', PROJECT, 'deliverables', ID]), {
    type: 'deliverable',
    teamId: 'team-1',
    projectId: PROJECT,
    deliverableId: ID,
  })
})

test('another address, or a malformed id, is not a deliverable', () => {
  for (const rest of [
    ['projects', PROJECT, 'deliverables'],
    ['projects', PROJECT, 'history', ID],
    ['projects', 'loja', 'deliverables', ID],
    ['projects', PROJECT, 'deliverables', '../x'],
    ['projects', PROJECT, 'deliverables', ID, 'comments'],
    ['agent', PROJECT, 'deliverables', ID],
  ])
    assert.equal(parseDeliverableLink('team-1', rest), null, rest.join('/'))
})

test('the menu filters by title or folder, ignoring case, and keeps the list order', () => {
  assert.deepEqual(
    matchDeliverables(rows, '').map((row) => row.title),
    ['Plano da loja', 'Revisão'],
  )
  assert.deepEqual(
    matchDeliverables(rows, 'REVI').map((row) => row.title),
    ['Revisão'],
  )
  assert.deepEqual(
    matchDeliverables(rows, 'entrega').map((row) => row.title),
    ['Plano da loja'],
  )
  assert.equal(matchDeliverables(rows, '', 1).length, 1)
  assert.deepEqual(matchDeliverables(rows, 'nada'), [])
})
