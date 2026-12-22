// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createWakeWordGate } from './wake.ts'

test('continuous wake-word gate rejects pre-wake phrases, strips wake prefix and debounces', () => {
  let clock = 1000
  const gate = createWakeWordGate({ wakeWord: 'skyberga', debounceMs: 1200, now: () => clock })

  // Phrases without wake word are discarded.
  assert.deepEqual(gate.check('rola para baixo', true), {
    allowed: false,
    error: 'voice_wake_required',
    stripped: '',
  })

  // Wake word + command in one utterance passes with stripped text.
  assert.deepEqual(gate.check('Oi Skyberga, rola para baixo', true), {
    allowed: true,
    armedOnly: false,
    stripped: 'rola para baixo',
  })

  // Bare wake word arms the next utterance.
  clock += 2000
  assert.deepEqual(gate.check('Skyberga', true), {
    allowed: true,
    armedOnly: true,
    stripped: '',
  })
  assert.equal(gate.isArmed(), true)
  // Duplicate bare wake within debounce stays armed without double-firing.
  clock += 300
  assert.deepEqual(gate.check('skyberga', false), {
    allowed: true,
    armedOnly: true,
    stripped: '',
  })
  // Next utterance executes and disarms.
  clock += 500
  assert.deepEqual(gate.check('próxima aba', true), {
    allowed: true,
    armedOnly: false,
    stripped: 'próxima aba',
  })
  assert.equal(gate.isArmed(), false)

  // Custom wake word + reset.
  gate.setWakeWord('computador')
  assert.deepEqual(gate.check('computador, pausa', true), {
    allowed: true,
    armedOnly: false,
    stripped: 'pausa',
  })
  gate.reset()
  assert.equal(gate.isArmed(), false)
})

test('the wake word is heard as the recognizer writes it, and other words are not it', () => {
  for (const heard of ['sky berga abre o app', 'Skyberg, abre o app', 'Esky berga abre o app']) {
    const gate = createWakeWordGate({ wakeWord: 'skyberga' })
    const result = gate.check(heard, true)

    assert.equal(result.allowed, !heard.startsWith('Esky'), heard)
    if (result.allowed) assert.equal(result.stripped, 'abre o app')
  }
  for (const other of ['iceberg à vista', 'sua conta chegou', 'segunda eu volto', 'só abre isso'])
    assert.equal(
      createWakeWordGate({ wakeWord: 'skyberga' }).check(other, true).allowed,
      false,
      other,
    )
})
