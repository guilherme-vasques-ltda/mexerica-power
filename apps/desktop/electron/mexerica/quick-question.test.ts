import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { beforeEach, mock, test } from 'node:test'

class HttpError extends Error {
  readonly status: number
  constructor(status: number) {
    super('refused')
    this.status = status
  }
}
const calls: unknown[][] = []
let refuse: number | undefined
let held = false

mock.module('../agent/http.ts', {
  namedExports: {
    AtlasHttpError: HttpError,
    callJson: async (...args: unknown[]) => {
      calls.push(args)
      if (refuse) throw new HttpError(refuse)
      const signal = args[5] as AbortSignal | undefined

      if (held && signal)
        await new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')))
        })

      return { version: 1 }
    },
  },
})
const { quickQuestionChannels } = await import('./quick-question.ts')
const request = {
  teamId: 'team',
  id: 'one',
  runtimeId: 'mine',
  question: 'When?',
  locale: 'pt-BR',
  search: false,
}
const windowOf = (id: number) => {
  const sender = Object.assign(new EventEmitter(), { id })

  return { event: { sender } as never, sender }
}
const signalOf = (at: number) => calls[at]?.[5] as AbortSignal

beforeEach(() => {
  calls.length = 0
  refuse = undefined
  held = false
})

test('the offer is null only on an older server', async () => {
  const offer = quickQuestionChannels['mexerica:quickQuestionOffer']

  assert.deepEqual(await offer(null, 'a team'), { version: 1 })
  assert.deepEqual(calls[0], ['GET', '/mexerica-quick-question?teamId=a+team'])
  refuse = 404
  assert.equal(await offer(null, 'team'), null)
  refuse = 500
  await assert.rejects(offer(null, 'team'))
})

test('a question carries what the person asked and can be cancelled by its id', async () => {
  held = true
  const { event, sender } = windowOf(1)
  const asked = quickQuestionChannels['mexerica:askQuickQuestion'](event, request)
  const refused = assert.rejects(asked, /aborted/)

  assert.deepEqual(calls[0]?.slice(0, 4), ['POST', '/mexerica-quick-question', request, 180_000])
  quickQuestionChannels['mexerica:cancelQuickQuestion'](event, 'another')
  assert.equal(signalOf(0).aborted, false)
  quickQuestionChannels['mexerica:cancelQuickQuestion'](event, 'one')
  await refused
  assert.equal(sender.listenerCount('destroyed'), 0)
})

test('another pane asks beside it, and closing the window stops them all', async () => {
  held = true
  const { event, sender } = windowOf(2)
  const first = assert.rejects(quickQuestionChannels['mexerica:askQuickQuestion'](event, request))
  const second = assert.rejects(
    quickQuestionChannels['mexerica:askQuickQuestion'](event, { ...request, id: 'two' }),
  )

  assert.equal(signalOf(0).aborted, false)
  assert.equal(signalOf(1).aborted, false)
  sender.emit('destroyed')
  await Promise.all([first, second])
  assert.equal(signalOf(0).aborted, true)
  assert.equal(signalOf(1).aborted, true)
})

test('a reloaded window stops the question it can no longer show', async () => {
  held = true
  const { event, sender } = windowOf(5)
  const asked = assert.rejects(quickQuestionChannels['mexerica:askQuickQuestion'](event, request))

  sender.emit('did-navigate')
  await asked
  assert.equal(signalOf(0).aborted, true)
  assert.equal(sender.listenerCount('destroyed'), 0)
})

test('a window cancels only its own question, one at a time', async () => {
  held = true
  const one = windowOf(3)
  const other = windowOf(4)
  const ask = (from: typeof one, id: string) =>
    assert.rejects(
      quickQuestionChannels['mexerica:askQuickQuestion'](from.event, { ...request, id }),
    )
  const asked = [ask(one, 'a'), ask(one, 'b'), ask(other, 'a')]

  quickQuestionChannels['mexerica:cancelQuickQuestion'](one.event, 'a')
  assert.deepEqual(
    [0, 1, 2].map((at) => signalOf(at).aborted),
    [true, false, false],
  )
  one.sender.emit('destroyed')
  other.sender.emit('destroyed')
  await Promise.all(asked)
})

test('reading the rest posts that page only and never starts another question', async () => {
  const continued = {
    teamId: 'team',
    id: 'one',
    url: 'https://example.com/a',
    continuation: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:1',
  }

  const read = quickQuestionChannels['mexerica:continueQuickQuestion']

  assert.deepEqual(await read(null as never, continued), { version: 1 })
  assert.deepEqual(calls[0], ['POST', '/mexerica-quick-question/continue', continued, 60_000])
  refuse = 404
  await assert.rejects(read(null as never, continued))
  assert.equal(calls.length, 2)
})
