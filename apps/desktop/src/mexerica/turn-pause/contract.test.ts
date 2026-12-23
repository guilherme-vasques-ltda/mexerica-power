import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  NO_TURN_PAUSE_CAPABILITIES,
  offersTurnPause,
  parseChatTurnPauses,
  parseTurnPause,
  parseTurnPauseCapabilities,
} from '../../../shared/mexerica/turn-pause.ts'

// The same literals the server's routes answer (apps/backend/src/mexerica/turn-pause/contract.test.ts).
const announced = {
  turnPause: { version: 1, continue: true, cancel: true, reassign: true, chats: true },
}
const stored = {
  pause: {
    id: 'p1',
    status: 'paused',
    code: 'repeat',
    count: 12,
    tool: 'Read',
    steps: 12,
    failed: 0,
    pausedAt: '2026-12-21T12:00:00.000Z',
    expiresAt: '2026-12-22T12:00:00.000Z',
    candidates: [{ sessionId: 'bot-b', title: 'Frida' }],
  },
}

test('an old server announces nothing, so the card stays off', () => {
  for (const body of [
    undefined,
    null,
    {},
    [],
    'x',
    { turnPause: true },
    { turnPause: { version: 0 } },
  ]) {
    assert.deepEqual(parseTurnPauseCapabilities(body), NO_TURN_PAUSE_CAPABILITIES)
    assert.equal(offersTurnPause(parseTurnPauseCapabilities(body)), false)
  }
})

test('each part is on only when the server says true', () => {
  assert.deepEqual(parseTurnPauseCapabilities(announced), {
    continue: true,
    cancel: true,
    reassign: true,
    chats: true,
  })
  const partial = parseTurnPauseCapabilities({
    turnPause: { version: 1, continue: true, cancel: 'yes', reassign: true },
  })

  assert.equal(partial.cancel, false)
  assert.equal(offersTurnPause(partial), false)
})

test('a newer version with the same parts is still understood', () => {
  assert.equal(
    offersTurnPause(
      parseTurnPauseCapabilities({ turnPause: { ...announced.turnPause, version: 2 } }),
    ),
    true,
  )
})

test('the open pause the server stores is read back with its Bots to reassign to', () => {
  assert.deepEqual(parseTurnPause(stored), {
    id: 'p1',
    code: 'repeat',
    count: 12,
    tool: 'Read',
    candidates: [{ sessionId: 'bot-b', title: 'Frida' }],
  })
})

test('no pause, a settled one or a strange answer is no card', () => {
  for (const body of [
    null,
    {},
    { pause: null },
    { pause: { ...stored.pause, status: 'resumed' } },
    { pause: { ...stored.pause, code: 'other' } },
    { pause: { ...stored.pause, count: 'many' } },
    { pause: { ...stored.pause, id: 5 } },
  ])
    assert.equal(parseTurnPause(body), null)
})

test('a candidate that is not a Bot with a title is dropped, and the tool may be missing', () => {
  const pause = parseTurnPause({
    pause: {
      ...stored.pause,
      tool: undefined,
      candidates: [{ sessionId: 1 }, null, { sessionId: 'b', title: 'B' }],
    },
  })

  assert.equal(pause?.tool, null)
  assert.deepEqual(pause?.candidates, [{ sessionId: 'b', title: 'B' }])
})

test('a server from before chats had the card still offers it in a direct conversation', () => {
  const before = parseTurnPauseCapabilities({
    turnPause: { version: 1, continue: true, cancel: true, reassign: true },
  })

  assert.equal(offersTurnPause(before), true)
  assert.equal(before.chats, false)
})

test('the pauses of a chat say whose turn each is and who may decide', () => {
  const entry = { ...stored.pause, sessionId: 'bot-a', botName: 'Nina', canDecide: true }

  assert.deepEqual(parseChatTurnPauses({ pauses: [entry] }), [
    { ...parseTurnPause(stored), sessionId: 'bot-a', botName: 'Nina', canDecide: true },
  ])
  // Anything but a literal true leaves the card without buttons.
  assert.equal(
    parseChatTurnPauses({ pauses: [{ ...entry, canDecide: 'yes' }] })[0]?.canDecide,
    false,
  )
  for (const body of [
    null,
    {},
    { pauses: 'x' },
    { pauses: [null, { ...entry, sessionId: undefined }, { ...entry, status: 'resumed' }] },
  ])
    assert.deepEqual(parseChatTurnPauses(body), [])
})

test('a Bot paused elsewhere is told by name alone, and an older server tells none', () => {
  assert.deepEqual(
    parseChatTurnPauses({
      pauses: [],
      away: [{ sessionId: 'bot-a', botName: 'Nina' }, null, { botName: 'Ada' }],
    }),
    [{ away: true, id: 'away:bot-a', sessionId: 'bot-a', botName: 'Nina', canDecide: false }],
  )
  assert.deepEqual(parseChatTurnPauses({ pauses: [] }), [])
  assert.deepEqual(parseChatTurnPauses({ pauses: [], away: 'x' }), [])
})
