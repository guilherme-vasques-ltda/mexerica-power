// What is never written, said or forgotten about a change that met someone else's.
import assert from 'node:assert/strict'
import test from 'node:test'

import { eventWhen } from './eventWhen.ts'
import {
  answer,
  event,
  key,
  move,
  moved,
  reading,
  refusal,
  scope,
  setup,
  silence,
} from './savingWorld.ts'

const conflict = () => Promise.reject(refusal('google_calendar_event_changed'))
const guest = (email: string) => ({
  email,
  self: false,
  organizer: false,
  responseStatus: 'accepted',
})
const theirs = event({ start: '2030-05-02T12:00:00Z', version: 'v9' })

test('a new description is never written again by itself after a conflict', async () => {
  const input = { ...move, description: 'Mine' }
  const { store, server, writes, entry } = setup()

  server.write = conflict
  server.read = async () => answer([event({ version: 'v5' })])
  await store.save(scope, event(), input)
  assert.equal(writes.length, 1)
  assert.equal(entry()?.phase, 'changed')

  // Trying again is the person's choice.
  server.write = () => Promise.resolve(moved())
  await store.retry(scope, key)
  assert.deepEqual([writes.length, writes[1].ref.version], [2, 'v5'])
})

test('a newer version does not say the description was saved', async () => {
  const { store, server, tick, entry, said } = setup()

  server.write = () => Promise.reject(silence())
  server.read = async () => answer([event({ version: 'v2' })])
  await store.save(scope, event(), { description: 'Mine' })
  await tick()
  await tick()
  assert.equal(entry()?.phase, 'unconfirmed')
  assert.ok(!said.includes('saved'))
})

test('an event no longer there is forgotten, and said once', async () => {
  const gone = async () => answer([])
  const forgotten = (world: ReturnType<typeof setup>) => {
    assert.equal(world.entry(), undefined)
    assert.deepEqual(
      world.said.filter((word) => word === 'gone'),
      ['gone'],
    )
    assert.deepEqual(world.shown(reading([])), [])
  }

  // While checking.
  const checking = setup()

  checking.server.write = () => Promise.reject(silence())
  checking.server.read = gone
  await checking.store.save(scope, event(), move)
  forgotten(checking)

  // Google does not have it any more, or a conflict finds it gone.
  for (const code of ['google_calendar_event_not_found', 'google_calendar_event_changed']) {
    const world = setup()

    world.server.write = () => Promise.reject(refusal(code))
    world.server.read = gone
    await world.store.save(scope, event(), move)
    forgotten(world)
  }

  // Trying again.
  const again = setup()

  again.server.write = () => Promise.reject(refusal('google_calendar_forbidden'))
  await again.store.save(scope, event(), move)
  again.server.read = gone
  await again.store.retry(scope, key)
  forgotten(again)
  assert.equal(again.writes.length, 1)

  // Part of a calendar, or a failed read, still says nothing.
  for (const read of [
    async () => answer([], 'partial'),
    async () => answer([], 'unavailable'),
    async () => {
      throw silence()
    },
  ]) {
    const world = setup()

    world.server.write = () => Promise.reject(silence())
    world.server.read = read
    await world.store.save(scope, event(), move)
    assert.ok(world.entry())
    assert.ok(!world.said.includes('gone'))
  }
})

test('guests others added stay when the change is written over a newer version', async () => {
  const original = event({ attendees: [guest('bia@example.test'), guest('gil@example.test')] })
  const current = event({
    version: 'v7',
    attendees: [guest('bia@example.test'), guest('gil@example.test'), guest('davi@example.test')],
  })
  // Added Caio and removed Gil.
  const input = { attendees: ['bia@example.test', 'caio@example.test'] }
  const { store, server, writes, tick, entry } = setup()

  server.write = () => Promise.reject(silence())
  server.read = async () => answer([original])
  await store.save(scope, original, input)
  await tick()
  await tick()
  server.read = async () => answer([current])
  server.write = () => Promise.resolve(current)
  await store.retry(scope, key)
  // Davi changed the event, so the first try shows it and the second writes.
  assert.equal(entry()?.phase, 'changed')
  await store.retry(scope, key)
  assert.deepEqual(writes[1].input.attendees, [
    'bia@example.test',
    'davi@example.test',
    'caio@example.test',
  ])

  // Already as asked counts the others' guests as theirs.
  const landed = setup()

  landed.server.write = () => Promise.reject(silence())
  landed.server.read = async () =>
    answer([
      event({
        attendees: ['bia', 'davi', 'caio'].map((name) => guest(`${name}@example.test`)),
      }),
    ])
  await landed.store.save(scope, original, input)
  assert.equal(landed.entry()?.phase, 'saved')
})

test('discarding keeps the newer time seen on Google until a later reading', async () => {
  const { store, server, shown } = setup()
  const before = reading([event()])

  server.write = conflict
  server.read = async () => answer([theirs])
  await store.save(scope, event(), move)
  store.discard(scope, key)
  assert.deepEqual(
    shown(before).map((item) => [item.start, item.save]),
    [[theirs.start, undefined]],
  )
  const later = event({ start: '2030-05-02T16:00:00Z' })

  assert.equal(shown(reading([later]))[0].start, later.start)
})

test('changed and unconfirmed are said once for each operation', async () => {
  const { store, server, tick, noticed } = setup()

  server.write = () => Promise.reject(silence())
  await store.save(scope, event(), move)
  assert.deepEqual(noticed, [])
  await tick()
  await tick()
  assert.deepEqual(noticed, ['unconfirmed'])
  store.observe(scope, reading([theirs]))
  store.observe(scope, reading([theirs]))
  assert.deepEqual(noticed, ['unconfirmed'])

  server.read = async () => answer([event({ start: '2030-05-02T13:00:00Z', version: 'v11' })])
  await store.retry(scope, key)
  assert.deepEqual(noticed, ['unconfirmed', 'changed'])
})

test('the same version in the reading: written once without one', async () => {
  const { store, server, writes, entry } = setup()

  server.write = () => (writes.length === 1 ? conflict() : Promise.resolve(moved()))
  await store.save(scope, event(), move)
  assert.deepEqual(
    writes.map(({ ref }) => ref.version),
    ['v1', undefined],
  )
  assert.equal(entry()?.phase, 'saved')

  const stuck = setup()

  stuck.server.write = conflict
  await stuck.store.save(scope, event(), move)
  assert.equal(stuck.writes.length, 2)
  assert.equal(stuck.entry()?.phase, 'changed')
})

test('an event of several days says the whole range', () => {
  const days = eventWhen({ start: '2030-05-02', end: '2030-05-05', allDay: true })
  const night = eventWhen({
    start: '2030-05-02T23:00:00',
    end: '2030-05-03T01:00:00',
    allDay: false,
  })

  assert.match(days, /May 2\D.*4, 2030/u)
  assert.match(night, /May 2, 2030.*May 3, 2030/u)
})
