// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withoutOwnVoice } from './own-voice.ts'

import type { AsrEngine, AsrEvent, HeardOver } from './asr.ts'
import type { SpeechEvent } from './speech.ts'

function rig(text: string) {
  let hear: (event: AsrEvent) => void = () => {}
  let follow: (event: SpeechEvent) => void = () => {}
  const state = {
    saying: null as string | null,
    stopped: 0,
    forgot: 0,
    over: undefined as HeardOver | undefined,
    answered: 0,
  }
  const tell = (event: SpeechEvent['event'], saying: string | null) => {
    state.saying = saying
    follow({ speechId: 's', part: 0, event })
  }
  const again: (HeardOver | undefined)[] = []
  const asr: AsrEngine = {
    id: 'fake',
    start: async () => true,
    stop: async () => {},
    cancel() {},
    forget(over) {
      state.forgot++
      again.push(over)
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
      takeOver() {
        const over = state.over

        state.over = undefined

        return over
      },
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
    again,
    start: () => tell('start', text),
    end: () => tell('end', null),
    cancel: () => tell('cancelled', null),
    say: (said: string) => hear({ type: 'partial', text: said }),
    ends: (said: string, alone: number[]) => hear({ type: 'final', text: said, alone }),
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

test('whoever talks over its voice is heard from there on, without the words it was saying', async () => {
  const r = rig('A primeira é às nove, com a equipe de vendas')
  const over = async () => {
    r.start()
    r.say('a primeira é às nove com')
    r.state.over = { sound: 'AAAA', since: 41.5 }
    r.cancel()
    r.cancel()
    r.say('a primeira é às nove com Skyberga')
    await tail()
  }

  await over()
  assert.deepEqual(r.again, [{ sound: 'AAAA', since: 41.5 }], 'once, however many parts were left')
  assert.deepEqual(r.heard, [], 'what was written while it talked is thrown away')
  r.say('equipe')
  r.say('Equipe de Skyberga que horas')
  r.ends('equipe de Skyberga que horas são', [3])
  assert.deepEqual(r.heard, ['Skyberga que horas', 'Skyberga que horas são'])
  assert.equal(r.state.answered, 0)
  await tail()
  r.say('equipe')
  assert.equal(r.heard.at(-1), 'equipe', 'only the first request may have its voice in front')
})

test('its own words never count as its name, even written a little differently', async () => {
  for (const [saying, echo] of [
    ['O nome dela é Skyberga', 'Skyberga'],
    ['A mexerica também se chama bergamota', 'Berga'],
    ['Que verba foi aprovada', 'Berba'],
  ] as const) {
    const r = rig(saying)

    r.start()
    r.state.over = { sound: 'AAAA', since: 3 }
    r.cancel()
    await tail()
    r.say(`${echo} abre o Safari`)
    assert.deepEqual(r.heard, ['abre o Safari'], echo)
  }
})
