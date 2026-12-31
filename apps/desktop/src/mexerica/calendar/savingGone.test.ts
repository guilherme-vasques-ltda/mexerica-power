// When an event is taken off the grid as no longer there, and when it is not.
import assert from 'node:assert/strict'
import test from 'node:test'

import { answer, event, key, move, reading, refusal, scope, setup, silence } from './savingWorld.ts'

const day = { from: '2030-05-02T00:00:00Z', to: '2030-05-03T00:00:00Z' }
const morning = { from: '2030-05-02T09:00:00Z', to: '2030-05-02T12:00:00Z' }
const nextWeek = { from: '2030-05-09T00:00:00Z', to: '2030-05-16T00:00:00Z' }
const gone = (said: string[]) => said.filter((word) => word === 'gone')

test('a write without an answer: gone only when two reads in a row do not find it', async () => {
  for (const [found, forgotten] of [
    [[false, false, false], true],
    [[true, false, false], true],
    [[false, true, false], false],
    [[true, true, false], false],
  ] as const) {
    const { store, server, said, tick, entry } = setup()
    let turn = 0

    server.write = () => Promise.reject(silence())
    server.read = async () => answer(found[turn] ? [event()] : [])
    await store.save(scope, event(), move)
    assert.ok(entry(), 'one read is not enough')
    turn = 1
    await tick()
    assert.ok(entry())
    turn = 2
    await tick()
    assert.equal(entry() === undefined, forgotten, found.join())
    assert.equal(gone(said).length, forgotten ? 1 : 0)
  }
})

test('try again on an unconfirmed change reads twice before saying it is gone', async () => {
  const { store, server, said, tick, entry } = setup()

  server.write = () => Promise.reject(silence())
  await store.save(scope, event(), move)
  await tick()
  await tick()
  let turn = 0

  // Missing once, then there: the event was on its way.
  server.read = async () => answer(turn++ === 0 ? [] : [event({ title: 'Theirs' })])
  await store.retry(scope, key)
  assert.equal(entry()?.phase, 'changed')
  assert.deepEqual(gone(said), [])

  const lost = setup()

  lost.server.write = () => Promise.reject(silence())
  await lost.store.save(scope, event(), move)
  await lost.tick()
  await lost.tick()
  const before = lost.reads.length

  lost.server.read = async () => answer([])
  await lost.store.retry(scope, key)
  assert.equal(lost.entry(), undefined)
  assert.equal(lost.reads.length, before + 2)
})

test('after a deletion here nothing of the change is left', async () => {
  const { store, server, said, shown } = setup()

  server.write = () => Promise.reject(refusal('google_calendar_forbidden'))
  server.read = async () => answer([event()])
  await store.save(scope, event(), move)
  store.observe(scope, reading([event({ title: 'Newer' })]))
  store.forget(scope, key)
  assert.deepEqual(shown(reading([])), [])
  assert.deepEqual(gone(said), [])
})

test('a later whole read over the time shown takes a left change off the grid', async () => {
  const refused = async () => {
    const world = setup()

    world.server.write = () => Promise.reject(refusal('google_calendar_forbidden'))
    await world.store.save(scope, event(), move)

    return world
  }
  const world = await refused()
  const { store, said, entry, shown } = world

  // Another period, part of a calendar, or a read without its window prove nothing.
  store.observe(scope, reading([]), nextWeek)
  store.observe(scope, reading([], 'partial'), day)
  store.observe(scope, reading([]))
  assert.equal(entry()?.phase, 'refused')
  store.observe(scope, reading([]), day)
  assert.equal(entry(), undefined)
  assert.deepEqual(shown(reading([])), [])
  assert.deepEqual(gone(said), ['gone'])

  // Unconfirmed shows two times: both must be covered.
  const unconfirmed = setup()

  unconfirmed.server.write = () => Promise.reject(silence())
  await unconfirmed.store.save(scope, event(), move)
  await unconfirmed.tick()
  await unconfirmed.tick()
  unconfirmed.store.observe(scope, reading([]), morning)
  assert.equal(unconfirmed.entry()?.phase, 'unconfirmed')
  unconfirmed.store.observe(scope, reading([]), day)
  assert.equal(unconfirmed.entry(), undefined)
})
