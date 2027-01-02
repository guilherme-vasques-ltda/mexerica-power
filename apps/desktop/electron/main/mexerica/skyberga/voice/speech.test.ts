// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { createSpeech } from './speech.ts'

function setup() {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill: () => true,
  })
  const heard: string[] = []
  const speech = createSpeech({
    platform: 'darwin',
    executable: '/opt/skyberga-voice',
    launch: (() => child) as never,
  })

  speech.onEvent((e) => heard.push(`${e.event} ${e.part}`))
  const tell = async (speechId: string | null, type: string, part?: number) => {
    child.stdout.write(JSON.stringify({ type, speechId, part }) + '\n')
    await new Promise((resolve) => setImmediate(resolve))
  }

  return { child, heard, speech, tell }
}

test('each part says when the voice begins it, and stopping ends the ones left once', async () => {
  const { heard, speech, tell } = setup()
  const id = speech.say(['Um.', 'Dois.', 'Três.'], 'pt-BR')

  assert.deepEqual(heard, [])
  await tell(id, 'start', 0)
  await tell(id, 'end', 0)
  await tell(id, 'start', 1)
  speech.stop()
  await tell(id, 'cancelled', 1)
  await tell(id, 'start', 2)
  assert.deepEqual(heard, ['start 0', 'end 0', 'start 1', 'cancelled 1', 'cancelled 2'])
})

test('a new reply takes over, and a late event of the one before says nothing', async () => {
  const { heard, speech, tell } = setup()
  const first = speech.say(['Um.'], 'pt-BR')
  const second = speech.say(['Outro.'], 'pt-BR')

  await tell(first, 'start', 0)
  await tell(second, 'start', 0)
  await tell(second, 'end', 0)
  assert.deepEqual(heard, ['cancelled 0', 'start 0', 'end 0'])
})

test('a voice that is missing or lost never leaves a part waiting', async () => {
  const { child, heard, speech, tell } = setup()

  await tell(speech.say(['Um.', 'Dois.'], 'gn'), 'error')
  assert.deepEqual(heard, ['cancelled 0', 'cancelled 1'])
  speech.say(['Três.'], 'pt-BR')
  child.emit('exit', 1)
  assert.deepEqual(heard.slice(2), ['cancelled 0'])
  assert.equal(createSpeech({ platform: 'linux', executable: '' }).say(['Oi.'], 'pt-BR'), null)
})

test('more parts go on after the ones before, and not after the speech is over or was cut', async () => {
  const { child, heard, speech, tell } = setup()
  const asked: string[] = []

  child.stdin.on('data', (line: Buffer) => asked.push(line.toString().trim()))
  speech.warm('pt-BR')
  const id = speech.say(['Um.'], 'pt-BR')!

  assert.equal(speech.more(id, ['Dois.', 'Três.']), true)
  assert.equal(speech.saying(), 'Um. Dois. Três.')
  for (const part of [0, 1, 2]) {
    await tell(id, 'start', part)
    await tell(id, 'end', part)
  }
  assert.equal(heard.at(-1), 'end 2')
  assert.equal(speech.saying(), null)
  assert.equal(speech.more(id, ['Tarde.']), false)
  const cut = speech.say(['Quatro.'], 'pt-BR')!

  speech.stop()
  assert.equal(speech.more(cut, ['Cinco.']), false)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(
    asked.map((line) => JSON.parse(line)).map(({ op, from }) => [op, from]),
    [
      ['warm', undefined],
      ['say', undefined],
      ['more', 1],
      ['say', undefined],
      ['stop', undefined],
    ],
  )
})

test('somebody talking over the voice ends it, and it listens only with the microphone open', async () => {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill: () => true,
  })
  const state = { open: false }
  const heard: string[] = []
  const speech = createSpeech({
    platform: 'darwin',
    executable: '/opt/skyberga-voice',
    launch: (() => child) as never,
    hears: () => state.open,
  })
  const listens = () =>
    (JSON.parse(String(child.stdin.read()).trim().split('\n').at(-1)!) as { listen: boolean })
      .listen

  speech.onEvent((e) => heard.push(`${e.event} ${e.part}`))
  speech.say(['Um.'], 'pt-BR')
  assert.equal(listens(), false)
  speech.stop()
  state.open = true
  const speechId = speech.say(['Um.', 'Dois.'], 'pt-BR')

  assert.equal(listens(), true)
  heard.length = 0
  child.stdout.write(JSON.stringify({ type: 'over', speechId }) + '\n')
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(heard, ['cancelled 0', 'cancelled 1'])
  assert.equal(speech.saying(), null)
  assert.equal(speech.takeOver(), undefined)
  const next = speech.say(['Um.'], 'pt-BR')

  child.stdout.write(
    JSON.stringify({ type: 'over', speechId: next, sound: 'AAAA', since: 7.5 }) + '\n',
  )
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(speech.takeOver(), { sound: 'AAAA', since: 7.5 })
  assert.equal(speech.takeOver(), undefined, 'heard once')
})
