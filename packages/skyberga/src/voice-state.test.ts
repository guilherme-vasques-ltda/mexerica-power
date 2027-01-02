// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isVoiceState, voiceStateOf } from './voice-state.ts'

import type { VoiceFacts } from './voice-state.ts'

const still: VoiceFacts = {
  asking: false,
  missing: null,
  paused: false,
  speaking: false,
  mic: false,
  turn: null,
  until: null,
  working: false,
  callable: false,
  reason: null,
}
const of = (facts: Partial<VoiceFacts>) => voiceStateOf({ ...still, ...facts })

test('it never says it listens or sleeps with the microphone closed', () => {
  const options = [true, false]

  for (const mic of options)
    for (const asking of options)
      for (const paused of options)
        for (const speaking of options)
          for (const working of options)
            for (const callable of options)
              for (const turn of ['listening', 'understanding', null] as const) {
                const now = of({ mic, asking, paused, speaking, working, callable, turn })

                assert.ok(isVoiceState(now))
                assert.equal(now.mic, mic ? 'open' : 'closed')
                if (now.state === 'listening' || now.state === 'sleeping') assert.ok(mic)
                if (now.state === 'mic-off') assert.ok(!mic)
              }
})

test('what needs the person comes first, and each state says why', () => {
  const busy = { mic: true, callable: true, working: true, speaking: true } as const

  assert.equal(of({ ...busy, asking: true, missing: 'screen' }).state, 'asking')
  assert.deepEqual(of({ ...busy, missing: 'screen' }), {
    state: 'blocked',
    mic: 'open',
    missing: 'screen',
  })
  assert.equal(of({ ...busy, paused: true }).state, 'paused')
  assert.equal(of(busy).state, 'speaking')
  assert.deepEqual(of({ ...busy, speaking: false, turn: 'listening', until: 9 }), {
    state: 'listening',
    mic: 'open',
    until: 9,
  })
  assert.equal(of({ ...busy, speaking: false }).state, 'working')
  assert.equal(of({ mic: true, callable: true }).state, 'sleeping')
  assert.equal(of({ callable: true, reason: 'password' }).reason, 'password')
  assert.equal(of({}).state, 'ready')
  assert.equal(isVoiceState({ state: 'listening', mic: 'open', extra: 1 }), false)
})
