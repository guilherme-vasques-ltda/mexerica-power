// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { createAnswerAloud } from './answer-aloud.ts'
import { createSpeech } from './speech.ts'

import type { SpeechEvent } from './speech.ts'

function rig() {
  let follow: (event: SpeechEvent) => void = () => {}
  let id = 0
  const state = { saying: false, off: false, answered: 0 }
  const said: string[] = []
  const aloud = createAnswerAloud({
    locale: () => 'pt-BR',
    answered: () => state.answered++,
    speech: {
      saying: () => (state.saying ? 'x' : null),
      talkedOver: () => false,
      say(parts) {
        if (state.off) return null
        state.saying = true
        said.push(`say ${parts.join('|')}`)

        return String(++id)
      },
      more(_id, parts) {
        if (state.saying) said.push(`more ${parts.join('|')}`)

        return state.saying
      },
      stop() {
        state.saying = false
        follow({ speechId: String(id), part: 0, event: 'cancelled' })
      },
      onEvent(listener) {
        follow = listener

        return () => {}
      },
    },
  })
  const write = (text: string) => {
    for (let at = 1; at <= text.length; at++) aloud.hear('a', text.slice(0, at), false)
  }
  const finish = (event: 'end' | 'cancelled') => {
    state.saying = false
    follow({ speechId: String(id), part: 0, event })
  }

  return { aloud, said, state, write, finish }
}

test('each sentence is said once, as soon as it is whole, and the rest when the answer ends', () => {
  const { aloud, said, state, write } = rig()

  write('São 3.5 km. Você chega às **nove**! Quer')
  assert.deepEqual(said, ['say São 3.5 km.', 'more Você chega às nove!'])
  aloud.hear('a', 'São 3.5 km. Você chega às **nove**! Quer a rota?', true)
  assert.deepEqual(said.at(-1), 'more Quer a rota?')
  assert.equal(state.answered, 0)
})

test('code is not read, and a new stretch goes on after the one before', () => {
  const { aloud, said, write } = rig()

  write('Rode isto:\n```\nnpm test. Ok!\n```\nPronto. Vou abrir')
  assert.deepEqual(said, ['say Rode isto:', 'more Pronto.'])
  aloud.hear('a', 'Abri', false)
  aloud.hear('a', 'Abri o Chrome.', true)
  assert.deepEqual(said.slice(2), ['more Vou abrir', 'more Abri o Chrome.'])
})

test('cut by the person it says no more of that answer, and the next one is said', () => {
  const { aloud, said, state, write, finish } = rig()

  write('Um. Dois. ')
  finish('cancelled')
  aloud.hear('a', 'Um. Dois. Três.', true)
  assert.deepEqual(said, ['say Um.', 'more Dois.'])
  assert.equal(state.answered, 1)
  aloud.hear('b', 'Outra.', true)
  assert.equal(said.at(-1), 'say Outra.')
})

test('silence in the middle is not the end of the answer', () => {
  const { aloud, said, state, write, finish } = rig()

  write('Vou olhar. ')
  finish('end')
  assert.equal(aloud.over(), false)
  aloud.hear('a', 'Vou olhar. Achei.', true)
  assert.deepEqual(said, ['say Vou olhar.', 'say Achei.'])
  finish('end')
  assert.equal(aloud.over(), true)
  state.off = true
  aloud.hear('b', 'Com a voz desligada.', true)
  assert.equal(state.answered, 1)
})

test('an answer the person stopped leaves nothing behind for the next one', () => {
  const { aloud, said, write, finish } = rig()

  write('Um. Dois e')
  finish('cancelled')
  aloud.hear('b', 'Outra. ', false)
  assert.deepEqual(said, ['say Um.', 'say Outra.'])
})

test('it is quiet when a step begins, and says what comes after the step', () => {
  const { aloud, said, state, write } = rig()

  write('Vou abrir a agenda. Depois eu')
  aloud.hush()
  assert.equal(state.saying, false)
  aloud.hear('a', 'Abri a agenda.', true)
  assert.deepEqual(said, ['say Vou abrir a agenda.', 'say Abri a agenda.'])
})

test('while the person talks nothing is said, nor the rest of that answer', () => {
  const { aloud, said } = rig()

  aloud.turn('button', true)
  aloud.turn('talking', true)
  aloud.turn('talking', false)
  aloud.hear('a', 'Um. ', false)
  aloud.turn('button', false)
  aloud.hear('a', 'Um. Dois.', true)
  assert.deepEqual(said, [])
  aloud.hear('b', 'Outra.', true)
  assert.deepEqual(said, ['say Outra.'])
})

test('with the screen locked, neither what waited to be said nor what comes after is said', () => {
  const state = { away: false }
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill: () => true,
  })
  const speech = createSpeech({
    platform: 'darwin',
    executable: '/opt/skyberga-voice',
    launch: (() => child) as never,
    allowed: () => !state.away,
  })
  const aloud = createAnswerAloud({ locale: () => 'pt-BR', answered: () => {}, speech })
  const asked = () =>
    String(child.stdin.read() ?? '')
      .split('\n')
      .filter(Boolean)
      .map((line) => (JSON.parse(line) as { op: string }).op)

  aloud.hear('a', 'Um. Dois. Três', false)
  assert.equal(asked()[0], 'say')
  state.away = true
  speech.stop()
  assert.deepEqual(asked(), ['stop'])
  assert.equal(speech.saying(), null)
  aloud.hear('a', 'Um. Dois. Três. Quatro. Cinco', false)
  speech.warm('pt-BR')
  state.away = false
  aloud.hear('a', 'Um. Dois. Três. Quatro. Cinco.', true)
  assert.deepEqual(asked(), [], 'back at the screen, the rest of that answer is only written')
})

test('refused between two sentences, the rest of that answer is only written', () => {
  const { aloud, said, state, finish } = rig()

  aloud.hear('a', 'Um. ', false)
  finish('end')
  state.off = true
  aloud.hear('a', 'Um. Dois. ', false)
  state.off = false
  aloud.hear('a', 'Um. Dois. Três.', true)
  assert.deepEqual(said, ['say Um.'])
  aloud.hear('b', 'Outra.', true)
  assert.deepEqual(said, ['say Um.', 'say Outra.'])
})
