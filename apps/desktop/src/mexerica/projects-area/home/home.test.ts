import assert from 'node:assert/strict'
import { test } from 'node:test'

import { placeWithin, projectPlaceFilter, projectPlaceOf } from './address.ts'
import { workGroupOf } from './work.ts'

import type { AreaTask } from '../model.ts'
import type { ProjectPlace } from './address.ts'

const task = (ref: string, extra: Partial<AreaTask> = {}): AreaTask => ({
  ref,
  title: ref,
  state: 'done',
  who: 'Codex',
  lastActivityAt: null,
  source: 'native',
  ...extra,
})
const lifecycle = (over: object) => ({
  settledAt: null,
  snoozedUntil: null,
  wokeReason: null,
  ...over,
})

test('every place in a project has an address that leads back to it', () => {
  const places: ProjectPlace[] = [
    { screen: 'chat' },
    { screen: 'work' },
    { screen: 'work', sessionId: 'session-1' },
    { screen: 'context', tab: 'overview' },
    { screen: 'context', tab: 'wiki' },
    { screen: 'context', tab: 'rules' },
    { screen: 'context', tab: 'rules', ruleId: 'new' },
    { screen: 'settings' },
    { screen: 'library' },
    { screen: 'members' },
    { screen: 'issues' },
    { screen: 'issues', issueId: '80000000-0000-4000-8000-000000000030' },
  ]

  for (const place of places)
    assert.deepEqual(projectPlaceOf(projectPlaceFilter('p', place)), place)
  for (const other of ['p/groups', 'p/loose', 'p/22222222-2222-2222-2222-222222222222'])
    assert.equal(projectPlaceOf(other), undefined)
})

test('only a Trabalho of the project has a place in it', () => {
  const mine = [{ sessionId: 'w1' }, {}]

  assert.deepEqual(placeWithin({ screen: 'work', sessionId: 'w1' }, mine), {
    screen: 'work',
    sessionId: 'w1',
  })
  assert.deepEqual(placeWithin({ screen: 'work', sessionId: 'w2' }, mine), { screen: 'work' })
  assert.deepEqual(placeWithin({ screen: 'work', sessionId: 'w1' }, []), { screen: 'work' })
  for (const place of [
    { screen: 'chat' },
    { screen: 'work' },
    { screen: 'context', tab: 'wiki' },
  ] as ProjectPlace[])
    assert.equal(placeWithin(place, []), place)
})

test('issues have a place only where the server keeps them, and a bad id leads to the chat', () => {
  const place: ProjectPlace = { screen: 'issues', issueId: '80000000-0000-4000-8000-000000000030' }

  assert.equal(placeWithin(place, [], true), place)
  assert.deepEqual(placeWithin(place, []), { screen: 'chat' })
  for (const bad of ['p/issues/LOJ-30', 'p/issues/..'])
    assert.deepEqual(projectPlaceOf(bad), { screen: 'chat' })
})

test('an answer that ended is to review until the person marks it done', () => {
  assert.equal(workGroupOf(task('a')), 'review')
  assert.equal(workGroupOf(task('a', { lifecycle: lifecycle({ settledAt: 'x' }) })), 'ready')
  assert.equal(workGroupOf(task('a', { lifecycle: lifecycle({ snoozedUntil: 'x' }) })), 'stopped')
  assert.equal(workGroupOf(task('a', { state: 'stopped' })), 'stopped')
  assert.equal(
    workGroupOf(task('a', { state: 'waiting', lifecycle: lifecycle({ settledAt: 'x' }) })),
    'waiting',
  )
})

test('work that went wrong has its own group, apart from what was stopped', () => {
  const failed = task('a', { state: 'failed' })

  assert.equal(workGroupOf(failed), 'failed')
  // Put off or settled by its person, it goes where they put it.
  assert.equal(workGroupOf({ ...failed, lifecycle: lifecycle({ snoozedUntil: 'x' }) }), 'stopped')
  assert.equal(workGroupOf({ ...failed, lifecycle: lifecycle({ settledAt: 'x' }) }), 'ready')
})
