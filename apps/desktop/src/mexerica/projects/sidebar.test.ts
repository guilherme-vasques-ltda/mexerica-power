import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withServerProjects } from './sidebar.ts'

import type { ServerProject } from './contract.ts'
import type { Item } from '../../components/sidebar/types'

const project = (id: string, name: string): ServerProject => ({
  id,
  name,
  folder: `Mexerica/${name.toLowerCase()}`,
  repos: [],
  instructions: '',
  visibility: 'team',
  memberIds: [],
  createdBy: 'u',
  canEdit: true,
  revision: 1,
})
const loja = project('p1', 'Loja')
const site = project('p2', 'Site')
const task = (key: string, extra: Partial<Item> = {}): Item => ({
  key,
  label: key,
  enabled: true,
  ...extra,
})
const props = (key: string, p: ServerProject | null, empty: boolean) => ({
  description: `${p?.name ?? 'none'}:${String(empty)}`,
})

test('with no project the list is the one it was', () => {
  const items = [task('a')]

  assert.equal(withServerProjects(items, [], props), items)
})

test("each project folds its tasks; tasks in none go under No project, a task's sub-agent stays", () => {
  const out = withServerProjects(
    [
      task('a', { mexericaProjectId: 'p1' }),
      task('b'),
      task('c', { parentKey: 'a', mexericaProjectId: 'p1' }),
      task('d', { mexericaProjectId: 'gone' }),
    ],
    [loja, site],
    props,
  )
  const byKey = new Map(out.map((item) => [item.key, item]))

  assert.deepEqual(
    out.filter((item) => item.project).map((item) => item.key),
    ['mexerica-project:p1', 'mexerica-project:p2', 'project:none'],
  )
  assert.equal(byKey.get('a')?.parentKey, 'mexerica-project:p1')
  assert.equal(byKey.get('b')?.parentKey, 'project:none')
  assert.equal(byKey.get('c')?.parentKey, 'a')
  assert.equal(byKey.get('d')?.parentKey, 'project:none')
  assert.equal(byKey.get('mexerica-project:p1')?.description, 'Loja:false')
  assert.equal(byKey.get('mexerica-project:p2')?.description, 'Site:true')
})

test('a project takes a task from its folder group; emptied folder and No project rows go', () => {
  const out = withServerProjects(
    [
      task('project:/Users/me/Mexerica/loja', { project: true }),
      task('project:none', { project: true }),
      task('a', { parentKey: 'project:/Users/me/Mexerica/loja', mexericaProjectId: 'p1' }),
      task('b', { parentKey: 'project:none', mexericaProjectId: 'p1' }),
    ],
    [loja],
    props,
  )

  assert.deepEqual(
    out.map((item) => [item.key, item.parentKey]),
    [
      ['mexerica-project:p1', undefined],
      ['a', 'mexerica-project:p1'],
      ['b', 'mexerica-project:p1'],
    ],
  )
})

test('a folder the person added stays, even when its tasks went to their project', () => {
  const out = withServerProjects(
    [
      task('project:/Users/me/Mexerica/loja', { project: true, actions: 'remove' }),
      task('a', { parentKey: 'project:/Users/me/Mexerica/loja', mexericaProjectId: 'p1' }),
    ],
    [loja],
    props,
  )

  assert.deepEqual(
    out.map((item) => item.key),
    ['mexerica-project:p1', 'project:/Users/me/Mexerica/loja', 'a'],
  )
})
