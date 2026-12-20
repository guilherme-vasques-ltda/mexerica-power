import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  createSkybergaFixtures,
  FIXTURE_NOW,
} from '../../../../../packages/skyberga/src/fixtures.ts'

import { createSessionTracker } from './session-tracker.ts'

import type { SessionSnapshot } from './bridge.ts'

const fixtures = createSkybergaFixtures(FIXTURE_NOW) as Record<string, SessionSnapshot>
const A = 'session-a'
const B = 'session-b'
const of = (name: string, sessionId: string, more: Partial<SessionSnapshot> = {}) =>
  ({ ...fixtures[name], sessionId, ...more }) as SessionSnapshot

// Regression (B.1 item 2): session B in `acting` was replaced by a late answer of session A.
test('a first read that arrives after a push never replaces the session main pushed', () => {
  const tracker = createSessionTracker()
  const read = tracker.ask()

  assert.equal(tracker.push(of('acting', B))?.sessionId, B)
  assert.equal(read.answer(of('idle', A))?.sessionId, B, 'the late read of A is dropped')
  assert.equal(tracker.current()?.state, 'acting')
})

test('a late answer to a command of one session never touches another', () => {
  const tracker = createSessionTracker()

  tracker.push(of('idle', A))
  const stop = tracker.ask(A)

  tracker.push(of('acting', B))
  assert.equal(stop.answer(of('stopped', A, { generation: 9 }))?.sessionId, B)
  assert.equal(tracker.current()?.state, 'acting')
  assert.equal(stop.stillThere(), false, 'its refusal would be about A, not about B')
  // Nor does a command of B accept the snapshot of some other session as its answer.
  const mode = tracker.ask(B)

  assert.equal(mode.answer(of('idle', A, { generation: 99 }))?.sessionId, B)
  assert.equal(mode.stillThere(), true)
})

test('the answer to a command of A never brings A back, even with nothing pushed since', () => {
  const tracker = createSessionTracker()

  tracker.push(of('stopped', A))
  // A new session is asked for, then a late click still sends a command of A.
  const start = tracker.ask()
  const stop = tracker.ask(A)

  assert.equal(start.answer(of('idle', B))?.sessionId, B)
  // The command of A was asked last, but it only ever speaks for A, which is gone from screen.
  assert.equal(stop.answer(of('stopped', A, { generation: 9 }))?.sessionId, B)
  assert.equal(tracker.current()?.state, 'idle')
})

test('the answer to a command of B is not a way in for a snapshot of the session on screen', () => {
  const tracker = createSessionTracker()

  tracker.push(of('idle', B))
  const command = tracker.ask(B)

  tracker.push(of('idle', A, { revision: 2 }))
  // Main answers the command of B with a snapshot of A: it is not this command's to give.
  assert.equal(command.answer(of('acting', A, { revision: 9 }))?.state, 'idle')
  assert.equal(tracker.current()?.revision, 2)
})

test('a late answer to start never replaces a session main pushed after it was asked', () => {
  const tracker = createSessionTracker()
  const start = tracker.ask()

  tracker.push(of('acting', B))
  assert.equal(start.answer(of('idle', A))?.sessionId, B)
})

test('answers are weighed by when they were asked, not by when they arrived', () => {
  const late = createSessionTracker()
  const read = late.ask()
  const start = late.ask()

  // The start was asked after the read: its session is the newer one, whichever lands first.
  assert.equal(start.answer(of('idle', B))?.sessionId, B)
  assert.equal(read.answer(of('stopped', A))?.sessionId, B)

  const early = createSessionTracker()
  const firstRead = early.ask()
  const laterStart = early.ask()

  assert.equal(firstRead.answer(of('stopped', A))?.sessionId, A)
  assert.equal(laterStart.answer(of('idle', B))?.sessionId, B)
})

test('within the session on screen, answers and pushes only ever move forward', () => {
  const tracker = createSessionTracker()
  const read = tracker.ask()

  tracker.push(of('idle', A, { generation: 2, revision: 3 }))
  // The read is about the same session and is ahead of the push: it counts.
  assert.equal(read.answer(of('observing', A, { generation: 2, revision: 5 }))?.revision, 5)
  const command = tracker.ask(A)

  tracker.push(of('paused_human', A, { generation: 3, revision: 1 }))
  assert.equal(command.stillThere(), false, 'the generation it was sent under was revoked')
  assert.equal(command.answer(of('observing', A, { generation: 2, revision: 9 }))?.generation, 3)
  assert.equal(tracker.push(of('idle', A, { generation: 2, revision: 99 }))?.generation, 3)
  assert.equal(tracker.push({ state: 'acting' }), tracker.current(), 'not a snapshot: dropped')
})

test('with nothing newer heard, a read or a start brings its session in', () => {
  const tracker = createSessionTracker()

  assert.equal(tracker.ask().answer(null), null)
  assert.equal(tracker.ask().answer(of('idle', A))?.sessionId, A)
  // After an ended session, a new start is the newest word.
  tracker.push(of('stopped', A, { generation: 2 }))
  assert.equal(tracker.ask().answer(of('idle', B))?.sessionId, B)
})
