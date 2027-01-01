import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fakeReading } from '../../../apps/desktop/electron/main/mexerica/skyberga/fake-reading.ts'
import { questionOf } from '../../../apps/desktop/electron/main/mexerica/skyberga/step-activity.ts'
import { windowView } from '../../../apps/desktop/electron/main/mexerica/skyberga/window-view.ts'
import { readWorkSteps } from '../../../apps/desktop/electron/main/mexerica/skyberga/work-step.ts'
import { question, observed } from './controls.mjs'
import { copyNote, replacement, schedule } from './records.mjs'

test('a destructive shortcut cannot name the object from an instruction', () => {
  const [step] = readWorkSteps([{ action: 'keys', keys: 'space', ends: 'delete', to: 'Guess' }])

  assert.equal(questionOf(step).to, 'Guess')
  assert.equal(question(step), null)
  assert.equal(question(step, 'Discard draft A'), 'Discard draft A')
})

test('a prefix is not the last page', () => {
  const state = fakeReading(
    {
      pid: 1,
      id: 1,
      app: 'Fixture',
      bundle: 'fixture',
      title: 'Index',
      short: 2,
      controls: Array.from({ length: 9 }, (_, n) => ({ role: 'AXHeading', label: `Item ${n}` })),
    },
    'first',
  )

  assert.equal(windowView(state).more, false)
  assert.equal(observed(state).more, true)
  assert.equal(observed(null).status, 'unavailable')
})

test('an ambiguous replacement is refused and replacement characters stay literal', () => {
  assert.equal(replacement('aaa', 'aa', 'x'), null)
  assert.equal(replacement('a b c', 'b', '$&'), 'a $& c')
})

test('a missing, ambiguous, empty or locked source is not copied', async () => {
  const item = { title: 'Draft', id: 'one' }

  for (const notes of [[], [item, item], [{ ...item, locked: true }], [item]]) {
    const store = () => ({ notes, note: { ...item, text: '' } })

    assert.equal(await copyNote(store, item.title), null)
  }
})

test('the new record must be visible on readback, exactly once and at the expected time', async () => {
  const args = {
    title: 'Review',
    calendarId: 'local',
    idempotencyKey: 'transaction-1',
    start: '2030-02-01T10:00:00Z',
    end: '2030-02-01T11:00:00Z',
  }
  const event = { ...args, id: 'record' }

  for (const events of [
    [],
    [event, event],
    [{ ...event, id: 'different' }],
    [{ ...event, start: args.end }],
    [event],
  ]) {
    let writes = 0
    const store = ({ op }) => {
      if (op === 'create_event') {
        writes++

        return { event }
      }

      return { events: writes ? events : [] }
    }

    assert.equal(
      await schedule(store, args),
      events.length === 1 && events[0] === event ? 'verified' : 'uncertain',
    )
    assert.equal(writes, 1)
  }
})
