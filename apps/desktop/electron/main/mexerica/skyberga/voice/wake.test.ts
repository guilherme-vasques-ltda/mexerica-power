// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createWakeWordGate, hintsFor } from './wake.ts'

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

test('after the name alone, a request has six seconds to begin and may take longer to end', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let clock = 1000
  let missed = 0
  const gate = createWakeWordGate({ now: () => clock, onMissed: () => missed++ })
  const pass = (ms: number) => {
    clock += ms
    t.mock.timers.tick(ms)
  }

  gate.check('Skyberga', true)
  pass(5000)
  gate.begin()
  pass(9000)
  assert.equal(missed, 0)
  const late = gate.check('escreve um e-mail para a equipe', true)

  assert.equal(late.allowed && late.stripped, 'escreve um e-mail para a equipe')
  assert.equal(gate.check('vamos almoçar', true).allowed, false)

  // Nothing said in time: it is told once, and words that come later are not a request.
  gate.check('Skyberga', true)
  pass(6000)
  assert.equal(missed, 1)
  gate.begin()
  assert.equal(gate.check('vamos almoçar', true).allowed, false)

  // A request, a second name or a closed microphone leaves nothing to tell.
  gate.check('Skyberga', true)
  gate.check('abre o app', true)
  pass(2000)
  gate.check('Skyberga', true)
  gate.reset()
  pass(20_000)
  assert.equal(missed, 1)

  // Words that began but never ended do not leave the gate open.
  gate.check('Skyberga', true)
  gate.begin()
  pass(20_001)
  assert.equal(gate.check('vamos almoçar', true).allowed, false)
})

test('Skyberga answers to "Ei Berga" and "Berga" as the recognizer writes them', () => {
  const asked = (text: string, wakeWord = 'skyberga') => {
    const result = createWakeWordGate({ wakeWord }).check(text, true)

    return result.allowed ? result.stripped : null
  }

  for (const call of [
    'Ei Berga',
    'Ei, Berga,',
    'Hey Berga',
    'Rei Berga',
    'Eiberga',
    'Reiberga',
    'Ei Berg',
    'Ei BH',
    'E aí Berga',
    'Ei Bega',
    'Hey Verga',
    'Berga',
    'Skyberga',
  ]) {
    assert.equal(asked(`${call} abre a agenda`), 'abre a agenda', call)
    assert.equal(asked(`${call} abre a agenda`, 'berga'), 'abre a agenda', call)
  }
  assert.equal(asked('Ei Berga'), '')
  assert.equal(asked('Ei Berga abre a agenda', 'computador'), null)
  for (const other of [
    'Ei, pega a bola',
    'Ei, Berta, vem cá',
    'Alberga muita gente',
    'Aberta a porta',
    'Bergamota é fruta',
    'Ei, bergamota',
    'iceberg à vista',
    'BH é uma cidade bonita',
    'E aí, vamos',
  ])
    assert.equal(asked(other), null, other)
  assert.deepEqual(hintsFor({ wakeWord: 'berga', words: ['Recife'] }), [
    'Skyberga',
    'Berga',
    'Ei Berga',
    'Hey Berga',
    'Recife',
  ])
  assert.deepEqual(hintsFor({ wakeWord: 'computador' }), ['Computador'])
})

test('after an answer the person goes on without the name, until silence or a word that ends it', () => {
  let clock = 1000
  let missed = 0
  const gate = createWakeWordGate({ now: () => clock, onMissed: () => missed++ })
  const asked = (text: string) => {
    const result = gate.check(text, true)

    return result.allowed ? result.stripped : null
  }

  assert.equal(asked('e amanhã'), null)
  gate.follow(8000)
  clock += 7000
  gate.begin()
  clock += 5000
  gate.begin()
  assert.equal(asked('e amanhã o que eu tenho'), 'e amanhã o que eu tenho')
  assert.equal(asked('vamos almoçar'), null)

  for (const end of ['Obrigado', 'pare', 'Pare, obrigada.']) {
    gate.follow(8000)
    gate.begin()
    assert.equal(asked(end), null, end)
    assert.equal(asked('vamos almoçar'), null)
  }

  gate.follow(8000)
  clock += 8001
  gate.begin()
  assert.equal(asked('vamos almoçar'), null)
  assert.equal(missed, 0)

  gate.follow(8000)
  assert.equal(asked('Ei Berga, abre a agenda'), 'abre a agenda')
})

test('"Ei" written as "Ele" in the last text still calls it', () => {
  for (const [text, asked] of [
    ['Ele Berga escreve para o Rui que eu chego às 10', 'escreve para o Rui que eu chego às 10'],
    ['Ele Berga volta', 'volta'],
  ] as const)
    assert.equal(createWakeWordGate().check(text, true).stripped, asked)
  for (const text of ['Ele volta', 'Ele enverga a camisa', 'Ele Perga volta'])
    assert.equal(createWakeWordGate().check(text, true).allowed, false)
})
