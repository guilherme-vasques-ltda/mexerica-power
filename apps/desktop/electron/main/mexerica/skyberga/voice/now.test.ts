// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { voiceNow } from './now.ts'
import { createVoiceTurn } from './turn.ts'

import type { PanelReply } from '../host-wire.ts'
import type { OwnVoice } from './now.ts'

test('one spoken request goes through each state, and the microphone sign stays true', () => {
  const now = { step: null as string | null, text: '', status: null as PanelReply['status'] | null }
  let own: OwnVoice = {
    mic: true,
    turn: null,
    until: null,
    reason: null,
    callable: true,
    missing: null,
  }
  let speaking = false
  let saying: string | null = null
  const read = () =>
    voiceNow(
      {
        hold: { current: () => null },
        work: {
          activity: () => ({ step: now.step, needs: null, hold: false, missed: false, job: null }),
          paused: () => false,
        },
        chat: {
          current: () => now.status && { id: 'r', status: now.status, text: now.text, waiting: 0 },
        },
        speech: { speaking: () => speaking, saying: () => saying },
      },
      null,
      own,
    )

  assert.deepEqual(read(), { state: 'sleeping', mic: 'open' })
  own = { ...own, turn: 'listening' }
  assert.equal(read().state, 'listening')
  own = { ...own, turn: null }
  now.status = 'working'
  assert.equal(read().state, 'understanding')
  now.step = 'Abrindo o Safari'
  assert.equal(read().state, 'working')
  now.step = null
  now.status = 'done'
  saying = 'São três horas.'
  assert.equal(read().state, 'working')
  speaking = true
  assert.equal(read().state, 'speaking')
  speaking = false
  saying = null
  own = { ...own, turn: 'listening', until: 5 }
  assert.deepEqual(read(), { state: 'listening', mic: 'open', until: 5 })
  own = { ...own, turn: null, until: null, mic: false, reason: 'password' }
  assert.deepEqual(read(), { state: 'mic-off', mic: 'closed', reason: 'password' })
})

test('the turn is told once per change, ends by itself, and the volume follows it', async () => {
  const levels: boolean[] = []
  let changes = 0
  let until: number | null = null
  let open = false
  const turn = createVoiceTurn({
    take: () => ({ mode: 'wake', ending: false }),
    open: () => open,
    until: () => (until !== null && performance.now() <= until ? until : null),
    reason: () => 'missing',
    level: (on) => levels.push(on),
    changed: () => changes++,
  })

  turn.tell()
  assert.deepEqual(turn.read(), { mic: false, turn: null, until: null, reason: 'missing' })
  open = true
  turn.tell()
  turn.tell()
  assert.equal(changes, 2)
  turn.heard(true)
  assert.equal(turn.read().turn, 'listening')
  until = performance.now() + 5000
  turn.heard(true)
  assert.equal(changes, 3)
  turn.heard(false)
  assert.equal(changes, 4)
  assert.ok(turn.read().until)
  until = null
  turn.tell()
  assert.equal(turn.read().turn, null)
  until = performance.now() + 30
  turn.tell()
  assert.equal(turn.read().turn, 'listening')
  await new Promise((resolve) => setTimeout(resolve, 90))
  assert.equal(turn.read().turn, null)
  assert.deepEqual(levels, [false, true, true, false, true, false])
  turn.dispose()
})
