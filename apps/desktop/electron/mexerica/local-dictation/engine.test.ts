import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LocalEngine } from './engine.ts'

import type { EngineProcess, WorkerReply, WorkerRequest } from './engine.ts'

function fakeEngine(idleMs?: number) {
  const started: { sent: WorkerRequest[]; reply: (r: WorkerReply) => void; exit: () => void }[] = []
  let killed = 0
  const engine = new LocalEngine(() => {
    const sent: WorkerRequest[] = []
    const heard: { message?: (reply: WorkerReply) => void; exit?: () => void } = {}

    started.push({ sent, reply: (r) => heard.message?.(r), exit: () => heard.exit?.() })

    return {
      postMessage: (message) => void sent.push(message),
      on: (event: 'message' | 'exit', listener: never) => {
        heard[event] = listener
      },
      kill: () => {
        killed += 1

        return true
      },
    } satisfies EngineProcess
  }, idleMs)

  return { engine, started, killed: () => killed }
}

test('one process answers each take with its own text and ends after a while without one', async () => {
  const { engine, started, killed } = fakeEngine(5)
  const takes = [
    engine.transcribe(new Uint8Array([1])),
    engine.transcribe(new Uint8Array([2])),
  ] as const

  assert.equal(started.length, 1)
  const [first, second] = started[0]!.sent

  started[0]!.reply({ id: second!.id, text: 'two' })
  await new Promise((done) => setTimeout(done, 15))
  assert.equal(killed(), 0)
  started[0]!.reply({ id: first!.id, text: 'one' })
  assert.deepEqual(await Promise.all(takes), ['one', 'two'])
  await new Promise((done) => setTimeout(done, 30))
  assert.equal(killed(), 1)
})

test('a take fails when the engine cannot read it or stops, and the next one starts it again', async () => {
  const { engine, started } = fakeEngine()
  const unread = engine.transcribe(new Uint8Array([1]))

  started[0]!.reply({ id: started[0]!.sent[0]!.id })
  await assert.rejects(unread)
  const crashed = engine.transcribe(new Uint8Array([2]))

  started[0]!.exit()
  await assert.rejects(crashed)
  const again = engine.transcribe(new Uint8Array([3]))

  assert.equal(started.length, 2)
  started[1]!.reply({ id: started[1]!.sent[0]!.id, text: 'back' })
  assert.equal(await again, 'back')
  engine.stop()
})
