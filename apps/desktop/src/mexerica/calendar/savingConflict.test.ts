// After a conflict: nothing is written without a version, nor over what the person has not seen.
import assert from 'node:assert/strict'
import test from 'node:test'

import { answer, conflict, event, key, move, moved, reading, scope, setup } from './savingWorld.ts'

import type { GoogleCalendarEvent } from '../../../shared/mexerica/google-calendar.ts'

const versions = (writes: { ref: { version?: string } }[]) => writes.map(({ ref }) => ref.version)
const guest = (email: string) => ({
  email,
  self: false,
  organizer: false,
  responseStatus: 'accepted',
})

const others: [string, Partial<GoogleCalendarEvent>][] = [
  ['time', { start: '2030-05-02T12:00:00Z' }],
  ['title', { title: 'Theirs' }],
  ['description', {}],
  ['guest', { attendees: [...event().attendees, guest('davi@example.test')] }],
]

for (const [what, change] of others)
  test(`a late list never lets a change go over someone else's ${what}`, async () => {
    const { store, server, writes, entry, shown } = setup()
    const theirs = event({ ...change, version: 'v9' })
    const input = what === 'description' ? { ...move, description: 'Mine' } : move

    // The list still has the event as it was.
    server.read = async () => answer([event()])
    server.write = conflict(theirs)
    await store.save(scope, event(), input)
    assert.equal(entry()?.phase, 'changed')
    assert.deepEqual(versions(writes), ['v1'])
    // A later reading of that list does not put the old event back on the card.
    const late = reading([event()])

    store.observe(scope, late)
    assert.equal(shown(late)[0].save?.google.version, 'v9')

    // Someone changes it again before the second write: the card shows that, and stops.
    const newer = event({ ...change, location: 'Room 2', version: 'v10' })

    server.write = conflict(newer)
    await store.retry(scope, key)
    assert.equal(versions(writes)[1], 'v9')
    assert.equal(entry()?.phase, 'changed')
    assert.equal(entry()?.server?.version, 'v10')
  })

test('a list that names versions another way never traps the change', async () => {
  const { store, server, writes, entry } = setup()
  const theirs = event({ title: 'Theirs', version: '"9"' })

  server.read = async () => answer([{ ...theirs, version: 'list-9' }])
  server.write = conflict(theirs)
  await store.save(scope, event(), move)
  store.observe(scope, reading([{ ...theirs, version: 'list-9' }]))
  server.write = () => Promise.resolve(moved())
  await store.retry(scope, key)
  assert.deepEqual(versions(writes), ['v1', '"9"'])
  assert.equal(entry()?.phase, 'saved')
})

test('a conflict again and again writes once more for each operation, always with a version', async () => {
  const { store, server, writes, entry } = setup()
  let turn = 1

  server.write = () => conflict(event({ version: `v${String(++turn)}` }))()
  await store.save(scope, event(), move)
  assert.deepEqual(versions(writes), ['v1', 'v2'])
  assert.equal(entry()?.phase, 'changed')
  await store.retry(scope, key)
  assert.deepEqual(versions(writes), ['v1', 'v2', 'v3', 'v4'])
  assert.equal(entry()?.server?.version, 'v5')
})

test('a conflict without the event is only shown, never written again', async () => {
  for (const current of [event(), event({ version: 'v5' })]) {
    const { store, server, writes, entry } = setup()

    server.read = async () => answer([current])
    server.write = conflict()
    await store.save(scope, event(), move)
    assert.deepEqual(versions(writes), ['v1'])
    assert.equal(entry()?.phase, 'changed')
  }
})
