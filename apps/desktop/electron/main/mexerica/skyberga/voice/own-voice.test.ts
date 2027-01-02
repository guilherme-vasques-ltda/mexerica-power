// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withoutOwnVoice } from './own-voice.ts'

import type { AsrEngine, AsrEvent } from './asr.ts'
import type { SpeechEvent } from './speech.ts'

function rig(text: string) {
  let hear: (event: AsrEvent) => void = () => {}
  let follow: (event: SpeechEvent) => void = () => {}
  const state = { saying: null as string | null, stopped: 0, forgot: 0, answered: 0 }
  const tell = (event: SpeechEvent['event'], saying: string | null) => {
    state.saying = saying
    follow({ speechId: 's', part: 0, event })
  }
  const asr: AsrEngine = {
    id: 'fake',
    start: async () => true,
    stop: async () => {},
    cancel() {},
    forget() {
      state.forgot++
    },
    onEvent(listener) {
      hear = listener

      return () => {}
    },
  }
  const engine = withoutOwnVoice(
    asr,
    {
      saying: () => state.saying,
      stop() {
        state.stopped++
        tell('cancelled', null)
      },
      onEvent(listener) {
        follow = listener

        return () => {}
      },
    },
    () => {
      state.answered++
    },
    20,
  )
  const heard: string[] = []

  engine.onEvent((event) => heard.push('text' in event ? event.text : event.type))

  return {
    state,
    heard,
    start: () => tell('start', text),
    end: () => tell('end', null),
    cancel: () => tell('cancelled', null),
    say: (said: string) => hear({ type: 'partial', text: said }),
    ready: () => hear({ type: 'ready' }),
  }
}
const tail = () => new Promise((resolve) => setTimeout(resolve, 160))

test('what it says itself is never heard as a request, nor the sound left after it', async () => {
  const r = rig('Skyberga abre a agenda e para aqui')

  r.say('antes')
  r.start()
  r.say('Skyberga abre a agenda')
  r.say('Skyberga abre a agenda e para')
  r.ready()
  r.end()
  r.say('aqui')
  setTimeout(() => r.say('aqui, escrito tarde'), 60)
  assert.deepEqual(r.heard, ['antes', 'ready'])
  assert.equal(r.state.stopped, 0)
  assert.equal(r.state.forgot, 0)
  await tail()
  assert.equal(r.state.forgot, 1)
  assert.equal(r.state.answered, 1)
  assert.deepEqual(r.heard, ['antes', 'ready', ''], 'what began before its voice is over, once')
  r.say('Ei Berga')
  assert.deepEqual(r.heard.at(-1), 'Ei Berga')
})

test('"pare" and "obrigado" over its voice make it stop', async () => {
  for (const word of ['pare', 'Obrigado!']) {
    const r = rig('Sua agenda tem três eventos')

    r.start()
    r.say(`sua agenda tem ${word}`)
    r.say(`sua agenda tem ${word}`)
    assert.deepEqual(r.heard, [])
    assert.ok(r.state.stopped >= 1)
    await tail()
    assert.equal(r.state.forgot, 1)
    assert.equal(r.state.answered, 0)
  }
})

test('a voice cut before its first sound takes nothing from what the person is saying', async () => {
  const r = rig('Sua agenda tem três eventos')

  r.say('Skyberga')
  r.cancel()
  r.say('Skyberga, escreve')
  await tail()
  r.say('Skyberga, escreve para o Rui')
  assert.equal(r.state.forgot, 0)
  assert.deepEqual(r.heard, ['Skyberga', 'Skyberga, escreve', 'Skyberga, escreve para o Rui'])
})
