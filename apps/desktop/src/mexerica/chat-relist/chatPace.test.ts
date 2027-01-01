import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chatChanged, pollChat } from './chatPace.ts'
import { followPace, leavePace } from './listPace.ts'

import type { TestContext } from 'node:test'

const chat = { teamId: 't', sessionId: 'a' }

function polled(t: TestContext, busy?: () => boolean) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 })
  const seen = { reads: 0 }
  const stop = pollChat(chat, () => seen.reads++, 5_000, { busy })

  return {
    readsIn: (ms: number) => {
      const before = seen.reads

      for (let at = 0; at < ms; at += 1_000) t.mock.timers.tick(1_000)

      return seen.reads - before
    },
    stop,
  }
}

test('an open chat rests only while its changes are pushed, and a change brings the pace back', (t) => {
  const { readsIn, stop } = polled(t)

  assert.equal(readsIn(60_000), 12, 'nothing is pushed')
  followPace('t')
  assert.equal(readsIn(60_000), 2, 'at rest')
  chatChanged('other')
  assert.equal(readsIn(20_000), 0)
  chatChanged('a')
  assert.equal(readsIn(10_000), 2, 'it changed')
  assert.equal(readsIn(20_000), 0, 'and rests again')

  leavePace('t')
  assert.equal(readsIn(60_000), 12, 'the push went away')
  stop()
  assert.equal(readsIn(60_000), 0)
})

test('a chat with something under way never rests', (t) => {
  followPace('t')
  const { readsIn, stop } = polled(t, () => true)

  assert.equal(readsIn(60_000), 12)
  stop()
  leavePace('t')
})
