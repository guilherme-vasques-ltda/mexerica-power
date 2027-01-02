// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createAnswerAloud } from './answer-aloud.ts'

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
      onEvent(listener) {
        follow = listener

        return () => {}
      },
    },
  })
  const write = (text: string) => {
    for (let at = 1; at <= text.length; at++) aloud.hear(text.slice(0, at), false)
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
  aloud.hear('São 3.5 km. Você chega às **nove**! Quer a rota?', true)
  assert.deepEqual(said.at(-1), 'more Quer a rota?')
  assert.equal(state.answered, 0)
})

test('code is not read, and a new stretch goes on after the one before', () => {
  const { aloud, said, write } = rig()

  write('Rode isto:\n```\nnpm test. Ok!\n```\nPronto. Vou abrir')
  assert.deepEqual(said, ['say Rode isto:', 'more Pronto.'])
  aloud.hear('Abri', false)
  aloud.hear('Abri o Chrome.', true)
  assert.deepEqual(said.slice(2), ['more Vou abrir', 'more Abri o Chrome.'])
})

test('cut by the person it says no more of that answer, and the next one is said', () => {
  const { aloud, said, state, write, finish } = rig()

  write('Um. Dois. ')
  finish('cancelled')
  aloud.hear('Um. Dois. Três.', true)
  assert.deepEqual(said, ['say Um.', 'more Dois.'])
  assert.equal(state.answered, 1)
  aloud.hear('Outra.', true)
  assert.equal(said.at(-1), 'say Outra.')
})

test('silence in the middle is not the end of the answer', () => {
  const { aloud, said, state, write, finish } = rig()

  write('Vou olhar. ')
  finish('end')
  assert.equal(aloud.over(), false)
  aloud.hear('Vou olhar. Achei.', true)
  assert.deepEqual(said, ['say Vou olhar.', 'say Achei.'])
  finish('end')
  assert.equal(aloud.over(), true)
  state.off = true
  aloud.hear('Com a voz desligada.', true)
  assert.equal(state.answered, 1)
})
