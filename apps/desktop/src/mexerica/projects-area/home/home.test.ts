import assert from 'node:assert/strict'
import { test } from 'node:test'

import { placeAbove, placeWithin, projectPlaceFilter, projectPlaceOf } from './address.ts'
import { groupWork, workGroupLabel, workGroupOf, workReason } from './work.ts'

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
    { screen: 'library' },
    { screen: 'members' },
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

test('Back goes up one step at a time', () => {
  const steps: string[] = []
  let place = projectPlaceOf('p/context/rules/rule-1')

  while (place) {
    steps.push(projectPlaceFilter('p', place))
    place = placeAbove(place)
  }
  assert.deepEqual(steps, ['p/context/rules/rule-1', 'p/context/rules', 'p'])
  assert.deepEqual(placeAbove({ screen: 'work', sessionId: 'a' }), { screen: 'work' })
  assert.deepEqual(placeAbove({ screen: 'work' }), { screen: 'chat' })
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
  assert.equal(workGroupLabel('failed'), 'Something went wrong')
  assert.equal(workReason(failed), '', 'the group already says it')
  assert.equal(workReason(task('b')), '', 'so does To review')
  assert.deepEqual(
    groupWork([task('b', { state: 'stopped' }), failed, task('c')], '', 'all').map((g) => g.group),
    ['failed', 'review', 'stopped'],
  )
  // Put off or settled by its person, it goes where they put it, and there it says what happened.
  const settled = { ...failed, lifecycle: lifecycle({ settledAt: 'x' }) }

  assert.equal(workGroupOf({ ...failed, lifecycle: lifecycle({ snoozedUntil: 'x' }) }), 'stopped')
  assert.equal(workGroupOf(settled), 'ready')
  assert.equal(workReason(settled), 'Something went wrong')
})

test('search ignores accents and the filter keeps one group', () => {
  const tasks = [
    task('Correção do menu', { lastActivityAt: '2026-01-01' }),
    task('Menu novo', { lastActivityAt: '2026-01-02' }),
    task('Outro', { state: 'waiting' }),
  ]

  assert.deepEqual(
    groupWork(tasks, 'MENU', 'all').map((g) => [g.group, g.items.map((item) => item.ref)]),
    [['review', ['Menu novo', 'Correção do menu']]],
  )
  assert.equal(groupWork(tasks, 'correcao', 'all')[0]?.items.length, 1)
  assert.deepEqual(
    groupWork(tasks, '', 'waiting').map((g) => g.group),
    ['waiting'],
  )
  assert.deepEqual(groupWork(tasks, 'nada', 'all'), [])
})
