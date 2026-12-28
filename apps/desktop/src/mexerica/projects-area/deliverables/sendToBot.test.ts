import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { sendFailure, sendToBot } from './summary.ts'

type Frame = { streamId: string; event: object }
type Start = { streamId: string; sessionId: string; teamId: string; messages: object[] }

const listeners = new Set<(frame: Frame) => void>()
const starts: Start[] = []
/** How many listeners were there when each start went out. */
const heard: number[] = []
let startFails: Error | undefined

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    api: {
      onAgentEvent: (listener: (frame: Frame) => void) => {
        listeners.add(listener)

        return () => listeners.delete(listener)
      },
      agentStart: async (args: Start) => {
        heard.push(listeners.size)
        starts.push(args)
        if (startFails) throw startFails
      },
    },
  },
})

function frames(...events: object[]) {
  const { streamId } = starts.at(-1)!

  for (const event of events) for (const listener of [...listeners]) listener({ streamId, event })
}

const sse = (data: object) => ({ type: 'sse', data })
const start = sse({ type: 'atlas-turn-start', messages: [] })
const accepted = sse({ type: 'phase', phase: 'request-accepted' })
const saving = sse({ type: 'phase', phase: 'saving-turn' })
const end = { type: 'end' }

const NOT_SENT = 'Not sent.'
const UNCONFIRMED = 'Could not confirm what happened to this message.'

/** What the person is told of a request answered with these events. */
async function told(...events: object[]): Promise<string> {
  const asked = sendToBot('team', 'chat', 'text').then(
    () => 'sent',
    (error: Error) =>
      error.message === 'AccountChangedError' ? 'nothing' : sendFailure(error, NOT_SENT),
  )

  frames(...events)

  return asked
}

beforeEach(() => {
  listeners.clear()
  starts.length = 0
  heard.length = 0
  startFails = undefined
})

test('sent only once the server has the message: queued, or a turn past its opening', async () => {
  assert.equal(await told({ type: 'queued' }, end), 'sent')
  assert.equal(await told(start, accepted, saving, end), 'sent')
  assert.equal(await told({ type: 'reset-partial' }, { type: 'queued' }, end), 'sent')
  assert.equal(listeners.size, 0)
})

test('a refusal is told as not sent', async () => {
  for (const type of [
    'agent-setup-required',
    'computer-wait-offer',
    'conversation-busy',
    'runtime-not-ready',
    'topic-send-refused',
  ])
    assert.equal(await told({ type }, end), NOT_SENT, type)
  assert.equal(await told({ type: 'error', error: 'HTTP 403' }, end), NOT_SENT)
  // The one refusal the server gives after the run opened, with nothing stored.
  assert.equal(await told(start, accepted, { type: 'topic-send-refused' }, end), NOT_SENT)
  assert.equal(listeners.size, 0)
})

test('without an answer to trust, it says so and never that the message was not sent', async () => {
  assert.equal(await told({ type: 'chat-unconfirmed' }, end), UNCONFIRMED)
  assert.equal(await told(end), UNCONFIRMED)
  assert.equal(await told(start, accepted, end), UNCONFIRMED)
  assert.equal(await told(start, accepted, { type: 'error', error: 'lost' }, end), UNCONFIRMED)
  assert.equal(await told(accepted, { type: 'runtime-not-ready' }, end), UNCONFIRMED)
  assert.equal(await told({ type: 'something-new' }, end), UNCONFIRMED)
  assert.equal(listeners.size, 0)
})

test('an account change or a sign-out is quiet', async () => {
  assert.equal(await told({ type: 'aborted' }, end), 'nothing')
  assert.equal(await told(start, { type: 'aborted' }, end), 'nothing')
  assert.equal(await told({ type: 'error', error: 'Not signed in' }, end), 'nothing')
  assert.equal(listeners.size, 0)
})

test('the listener is there before the start, and hears only its own stream', async () => {
  let done = false
  const asked = sendToBot('team', 'chat', 'text').then(() => {
    done = true
  })

  assert.deepEqual(heard, [1])
  for (const listener of [...listeners]) {
    listener({ streamId: 'another', event: { type: 'queued' } })
    listener({ streamId: 'another', event: { type: 'error', error: 'x' } })
    listener({ streamId: 'another', event: end })
  }
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(done, false)
  assert.equal(listeners.size, 1)
  frames({ type: 'queued' }, end)
  await asked
  assert.equal(listeners.size, 0)
})

test('the same request while one waits is one message; another one, or a later one, goes', async () => {
  const both = Promise.all([sendToBot('team', 'chat', 'text'), sendToBot('team', 'chat', 'text')])

  assert.equal(starts.length, 1)
  assert.equal(listeners.size, 1)
  const other = sendToBot('team', 'other', 'text')

  assert.equal(starts.length, 2)
  frames({ type: 'queued' }, end)
  await other
  starts.pop()
  frames({ type: 'chat-unconfirmed' }, end)
  await assert.rejects(both)
  assert.equal(await told({ type: 'queued' }, end), 'sent')
  assert.equal(starts.length, 2)
})

test('a start that never left the window is told as not sent and leaves no listener', async () => {
  startFails = new Error('No handler')
  const failed = await sendToBot('team', 'chat', 'text').catch((error: unknown) => error)

  assert.equal(sendFailure(failed, NOT_SENT), NOT_SENT)
  assert.equal(listeners.size, 0)
})
