import assert from 'node:assert/strict'
import test from 'node:test'

import {
  defaultRepos,
  needsMoreRepos,
  newCopySelection,
  setRepos,
  toggleRepo,
} from './repo-selection.ts'

const repo = (name: string) => ({ name, branch: 'main' })
const three = ['api', 'site', 'app'].map(repo)
const four = [...three, repo('docs')]

test('checks every repository up to three and none above that', () => {
  assert.deepEqual(defaultRepos(three), ['api', 'site', 'app'])
  assert.deepEqual(defaultRepos(four), [])
})

test('a new copy carries repositories only with the option on and two or more found', () => {
  assert.deepEqual(newCopySelection(three, true), {
    mode: 'worktree',
    branchSlug: 'task',
    repos: ['api', 'site', 'app'],
  })
  assert.deepEqual(newCopySelection(four, true).repos, [])
  assert.deepEqual(newCopySelection(three, false), { mode: 'worktree', branchSlug: 'task' })
  assert.deepEqual(newCopySelection([repo('api')], true), { mode: 'worktree', branchSlug: 'task' })
})

test('toggling keeps the name and adds or removes one repository', () => {
  const start = { mode: 'worktree' as const, branchSlug: 'fix', repos: ['api'] }

  assert.deepEqual(toggleRepo(start, 'site', true), { ...start, repos: ['api', 'site'] })
  assert.deepEqual(toggleRepo(start, 'api', false), { ...start, repos: [] })
  assert.deepEqual(toggleRepo({ mode: 'worktree', branchSlug: 'fix' }, 'api', true).repos, ['api'])
})

test('uses a multi-repository copy only with two or more checked and the option on', () => {
  const two = { mode: 'worktree' as const, branchSlug: 'fix', repos: ['api', 'site'] }

  assert.deepEqual(setRepos(two, true), ['api', 'site'])
  assert.equal(setRepos(two, false), undefined)
  assert.equal(setRepos({ ...two, repos: ['api'] }, true), undefined)
  assert.equal(setRepos({ mode: 'folder' }, true), undefined)
  assert.equal(setRepos({ mode: 'existing', worktreeId: 'w' }, true), undefined)
})

test('a folder that is not a repository needs two checked repositories', () => {
  const one = { mode: 'worktree' as const, branchSlug: 'fix', repos: ['api'] }

  assert.equal(needsMoreRepos({ baseBranch: null }, one, true), true)
  assert.equal(needsMoreRepos({ baseBranch: 'main' }, one, true), false)
  assert.equal(
    needsMoreRepos({ baseBranch: null }, { ...one, repos: ['api', 'site'] }, true),
    false,
  )
  assert.equal(needsMoreRepos({ baseBranch: null }, { mode: 'folder' }, true), false)
  assert.equal(needsMoreRepos({ baseBranch: null }, undefined, true), false)
  assert.equal(
    needsMoreRepos({ baseBranch: null }, { mode: 'worktree', branchSlug: 'fix' }, true),
    false,
  )
})
