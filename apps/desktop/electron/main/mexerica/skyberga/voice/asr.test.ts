// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { createAppleSpeechAsrEngine, createFakeAsrEngine, createSherpaAsrStub } from './asr.ts'
import { encodePcm16Wav } from './utterance.ts'

import type { AsrEvent } from './asr.ts'

test('apple-speech adapter returns voice_local_unavailable off macOS and parses helper events on macOS', async () => {
  const nonMacEvents: AsrEvent[] = []
  const winEngine = createAppleSpeechAsrEngine({
    platform: 'win32',
    executable: '/opt/skyberga-asr',
  })

  winEngine.onEvent((e) => nonMacEvents.push(e))
  assert.equal(await winEngine.start({ locale: 'pt-BR', onDeviceOnly: true }), false)
  assert.deepEqual(nonMacEvents, [{ type: 'error', code: 'voice_local_unavailable' }])

  // macOS path with fake spawned child process.
  const macEvents: AsrEvent[] = []
  const sentStdin: string[] = []
  let killed = false
  const child = new EventEmitter() as EventEmitter & {
    stdin: PassThrough
    stdout: PassThrough
    exitCode: number | null
    signalCode: NodeJS.Signals | null
    kill: () => boolean
  }

  child.stdin = new PassThrough()
  child.stdout = new PassThrough()
  child.exitCode = null
  child.signalCode = null
  child.kill = () => {
    killed = true

    return true
  }
  child.stdin.on('data', (chunk: Buffer) => sentStdin.push(chunk.toString('utf8')))

  const macEngine = createAppleSpeechAsrEngine({
    platform: 'darwin',
    executable: '/opt/skyberga-asr',
    launch: (() => child) as never,
  })

  macEngine.onEvent((e) => macEvents.push(e))
  assert.equal(await macEngine.start({ locale: 'pt-BR', onDeviceOnly: true }), true)
  child.stdout.write(JSON.stringify({ type: 'level', rms: 0.4 }) + '\n')
  child.stdout.write(JSON.stringify({ type: 'partial', text: 'rola' }) + '\n')
  child.stdout.write(JSON.stringify({ type: 'final', text: 'rola para baixo' }) + '\n')
  child.stdout.write(JSON.stringify({ type: 'final', text: 'fim', cut: false }) + '\n')
  child.stdout.write(JSON.stringify({ type: 'final', text: 'e aí', cut: true }) + '\n')
  child.stdout.write(JSON.stringify({ type: 'final', text: 'a'.repeat(2001) }) + '\n')
  await new Promise((r) => setTimeout(r, 15))
  macEngine.hurry?.('rola para baixo')
  await macEngine.stop()

  assert.equal(killed, true)
  assert.ok(sentStdin.some((line) => line.includes('"onDeviceOnly":true')))
  assert.ok(sentStdin.some((line) => line.includes('{"op":"hurry","text":"rola para baixo"}')))
  assert.ok(macEvents.some((e) => e.type === 'partial' && e.text === 'rola'))
  assert.ok(macEvents.some((e) => e.type === 'final' && e.text === 'rola para baixo'))
  assert.deepEqual(macEvents.slice(-3), [
    { type: 'final', text: 'fim' },
    { type: 'final', text: 'e aí', cut: true },
    { type: 'final', text: 'a'.repeat(2000), cut: true },
  ])
})

test('sherpa stub reports voice_local_unavailable and fake engine replays in-memory WAV', async () => {
  const stubEvents: AsrEvent[] = []
  const stub = createSherpaAsrStub()

  stub.onEvent((e) => stubEvents.push(e))
  assert.equal(await stub.start({ locale: 'en-US' }), false)
  assert.deepEqual(stubEvents, [{ type: 'error', code: 'voice_local_unavailable' }])

  // Fake WAV replay emits partial before final and never touches disk.
  const events: AsrEvent[] = []
  const samples = new Int16Array(16_000)

  for (let i = 0; i < 4800; i++)
    samples[i] = Math.round(12_000 * Math.sin((2 * Math.PI * 440 * i) / 16_000))
  const wav = encodePcm16Wav(samples, 16_000)
  const fake = createFakeAsrEngine({
    pauseMs: 350,
    silenceCloseMs: 650,
    transcribe: async () => 'para',
  })

  fake.onEvent((e) => events.push(e))
  await fake.start({ locale: 'pt-BR' })
  const commits = await fake.replayWav(wav)

  assert.equal(commits.length, 1)
  assert.equal(commits[0]?.text, 'para')
  assert.ok(events.some((e) => e.type === 'partial' && e.text === 'para'))
  assert.ok(events.some((e) => e.type === 'final' && e.text === 'para'))
})

test('stopping waits for the last words, and a helper that is lost says so', async () => {
  const helpers: (EventEmitter & { stdin: PassThrough; stdout: PassThrough })[] = []
  const events: AsrEvent[] = []
  const engine = createAppleSpeechAsrEngine({
    platform: 'darwin',
    executable: '/opt/skyberga-asr',
    launch: (() => {
      const child = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(),
        stdout: new PassThrough(),
        exitCode: null,
        signalCode: null,
        kill: () => true,
      })

      child.stdin.on('data', (chunk: Buffer) => {
        if (!chunk.toString('utf8').includes('"stop"')) return
        child.stdout.write('{"type":"final","text":"rola para baixo"}\n{"type":"end"}\n')
      })
      helpers.push(child)

      return child
    }) as never,
  })

  engine.onEvent((event) => events.push(event))
  await engine.start({ locale: 'pt-BR' })
  await engine.stop()
  assert.deepEqual(events, [{ type: 'final', text: 'rola para baixo' }])

  await engine.start({ locale: 'pt-BR' })
  helpers[0]?.emit('exit')
  assert.equal(events.length, 1)
  helpers[1]?.emit('exit')
  assert.deepEqual(events.at(-1), { type: 'error', code: 'voice_local_unavailable' })
})
