import assert from 'node:assert/strict'
import { test } from 'node:test'

import { boardColumns, groupIssues, listFilter, withoutNested } from './model.ts'

import type { Issue, IssueMeta, IssueState } from '../../../shared/mexerica/project-issues/model.ts'

const state = (id: string, type: IssueState['type'], position: number): IssueState => ({
  id,
  name: id,
  type,
  color: '#000000',
  position,
})
const states = [
  state('backlog', 'backlog', 1),
  state('todo', 'unstarted', 2),
  state('doing', 'started', 3),
  state('review', 'started', 4),
  state('done', 'completed', 5),
]
const issue = (id: string, at: string, priority = 0, parentId: string | null = null) =>
  ({
    id,
    priority,
    parentId,
    state: states.find((each) => each.id === at)!,
    team: { id: 'team' },
    assignee: null,
    project: null,
  }) as unknown as Issue
const meta = { teams: [{ id: 'team', states }] } as unknown as IssueMeta

test('the list groups by the team states, the furthest along first', () => {
  const issues = [issue('a', 'backlog'), issue('b', 'doing'), issue('c', 'review')]
  const groups = groupIssues([...issues, issue('d', 'todo')], 'state', meta)

  assert.deepEqual(
    groups.map((group) => group.key),
    ['review', 'doing', 'todo', 'backlog'],
  )
})

test('by priority, urgent comes first and none last', () => {
  const groups = groupIssues(
    [issue('a', 'todo', 0), issue('b', 'todo', 3), issue('c', 'todo', 1)],
    'priority',
    meta,
  )

  assert.deepEqual(
    groups.map((group) => group.priority),
    [1, 3, 0],
  )
})

test('the board keeps empty columns and can leave the finished ones out', () => {
  const keys = (showDone: boolean) => boardColumns([], meta, showDone).map((column) => column.key)

  assert.deepEqual(keys(true), ['backlog', 'todo', 'doing', 'review', 'done'])
  assert.deepEqual(keys(false), ['backlog', 'todo', 'doing', 'review'])
})

test('a sub-issue stays inside its parent only when the parent is shown', () => {
  const shown = withoutNested([
    issue('parent', 'todo'),
    issue('child', 'todo', 0, 'parent'),
    issue('orphan', 'todo', 0, 'elsewhere'),
  ])

  assert.deepEqual(
    shown.map((each) => each.id),
    ['parent', 'orphan'],
  )
})

test('tabs ask the server for kinds of state, and "mine" for the viewer', () => {
  const base = { chips: [], q: '', showDone: true }

  assert.deepEqual(listFilter({ ...base, tab: 'all' }), {})
  assert.deepEqual(listFilter({ ...base, tab: 'active' }), {
    stateType: ['started', 'unstarted'],
  })
  assert.deepEqual(listFilter({ ...base, tab: 'mine' }, 'me'), { assignee: ['me'] })
})
