import assert from 'node:assert/strict'
import { test } from 'node:test'

import { nestItems } from './nest-items.ts'
import { withProjects } from './task-projects.ts'

import type { Item } from './types'

const task = (key: string, projectPath?: string, parentKey?: string): Item => ({
  key,
  label: key,
  enabled: true,
  ...(projectPath ? { projectPath } : {}),
  ...(parentKey ? { parentKey } : {}),
})
const shape = (items: Item[]) =>
  nestItems(items).map(({ item, depth }) => `${'  '.repeat(depth)}${item.label}`)

test('without a project, Tasks stay a flat list', () => {
  const tasks = [task('a'), task('b')]

  assert.equal(
    withProjects(tasks, [], () => ({})),
    tasks,
  )
})

test('tasks fold under their project, newest project first, and the rest under No project', () => {
  const items = withProjects(
    [
      task('fix', '/code/infra'),
      task('thread', '/code/infra', 'fix'),
      task('chat'),
      task('docs', '/code/site'),
    ],
    ['/code/empty', '/code/site'],
    () => ({}),
  )

  assert.deepEqual(shape(items), [
    'infra',
    '  fix',
    '    thread',
    'site',
    '  docs',
    'empty',
    'No project',
    '  chat',
  ])
})

test('a project row knows whether it holds any task', () => {
  const empty: Record<string, boolean> = {}

  withProjects([task('fix', '/code/infra')], ['/code/empty'], (key, _path, isEmpty) => {
    empty[key] = isEmpty

    return {}
  })
  assert.deepEqual(empty, { 'project:/code/infra': false, 'project:/code/empty': true })
})

test('one project can own many workspaces. Tasks and nested subtasks stay flat under their owner, with real working folders unchanged', () => {
  const projects = ['Titanos', 'Mexerica'].map((name) => ({
    name,
    id: `${name}-id`,
    revision: '1',
    folders: ['web', 'api', 'app'].map((folder) => `/${name}/${folder}`),
    enabled: true,
    note: '',
    personalId: '',
    wikiId: '',
  }))
  const rows = withProjects(
    [
      task('layout', '/Titanos/web'),
      task('change X', '/Titanos/api'),
      task('child', undefined, 'change X'),
      task('mobile', '/Titanos/app'),
      task('desktop', '/Mexerica/app'),
    ],
    ['/Titanos/api', '/other'],
    () => ({}),
    projects,
  )

  assert.deepEqual(shape(rows), [
    'Titanos',
    '  layout',
    '  change X',
    '    child',
    '  mobile',
    'Mexerica',
    '  desktop',
    'other',
  ])
  assert.equal(rows.find((item) => item.key === 'change X')?.projectPath, '/Titanos/api')
})

test('worktree chats group under their source project and retain their execution directories', () => {
  const items = withProjects(
    [task('a', '/worktrees/a/apps/site'), task('b', '/worktrees/b/apps/site')],
    [],
    () => ({}),
    [],
    [
      { workspacePath: '/worktrees/a/apps/site', sourceRoot: '/source/site' },
      { workspacePath: '/worktrees/b/apps/site', sourceRoot: '/source/site' },
    ],
  )

  assert.deepEqual(shape(items), ['site', '  a', '  b'])
  assert.equal(items.find((entry) => entry.key === 'a')?.projectPath, '/worktrees/a/apps/site')
})
