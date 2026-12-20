// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { Rejected } from './adapter'
import {
  accepted,
  harness,
  key,
  record,
  remote,
  run,
  session,
  target,
  token,
} from './rest-cloudroom.fixture'

const done = { state: 'completed', error: null }
const receipt = (sequence: number, request: string, state: string) =>
  record(sequence, 'receipt', { request_id: request, state })
const say = (sequence: number, delta: string) => record(sequence, 'text_delta', { delta })

async function reply(...events: unknown[]) {
  const h = harness(done, { events })

  return (await h.cloudroom.status(target, token, remote, true)).summary
}

describe('Cloudroom result stays inside its own turn', () => {
  test('a later receipt of the same turn keeps the text already read', async () => {
    expect(
      await reply(receipt(1, run, 'delivered'), say(2, 'resposta'), receipt(3, run, 'completed')),
    ).toBe('resposta')
  })
  test('text after another turn starts is never added to this result', async () => {
    expect(
      await reply(
        receipt(1, run, 'delivered'),
        say(2, 'resultado autorizado'),
        receipt(3, 'follow-1', 'delivered'),
        say(4, 'NAO AUTORIZADO'),
      ),
    ).toBe('resultado autorizado')
  })
  test('nothing after this turn ended is read, even without another receipt', async () => {
    expect(
      await reply(
        receipt(1, run, 'delivered'),
        say(2, 'A'),
        receipt(3, run, 'completed'),
        say(4, 'B'),
      ),
    ).toBe('A')
  })
  test('a turn announced by a state record also ends the result', async () => {
    expect(
      await reply(
        receipt(1, run, 'delivered'),
        say(2, 'A'),
        record(3, 'state', { state: 'running', request_id: 'follow-1' }),
        say(4, 'B'),
      ),
    ).toBe('A')
  })
  test('text of the turn running while this one waited in the queue is not this result', async () => {
    expect(
      await reply(
        receipt(1, 'earlier', 'delivered'),
        receipt(2, run, 'accepted'),
        say(3, 'earlier reply'),
        receipt(4, 'earlier', 'completed'),
        receipt(5, run, 'delivered'),
        say(6, 'this reply'),
      ),
    ).toBe('this reply')
  })
  test('a prompt only queued behind this turn does not cut it short', async () => {
    expect(
      await reply(
        receipt(1, run, 'delivered'),
        say(2, 'first '),
        receipt(3, 'follow-1', 'accepted'),
        say(4, 'second'),
        receipt(5, run, 'completed'),
      ),
    ).toBe('first second')
  })
})

describe('Cloudroom long or unreadable logs', () => {
  test('a log longer than the read limit keeps the text read and says it is incomplete', async () => {
    const page = (from: number) =>
      Array.from({ length: 256 }, (_, i) =>
        i === 0 && from === 0 ? receipt(1, run, 'delivered') : say(from + i + 1, 'x'),
      )
    const h = harness(done, ...[0, 256, 512, 768].map((from) => ({ events: page(from) })))
    const result = await h.cloudroom.status(target, token, remote, true)

    expect(result.status).toBe('completed')
    expect(result.summary).toStartWith('xxx')
    expect(result.summary).toContain('[resposta incompleta')
    expect(h.calls).toHaveLength(5)
  })
  test('a failed log read still returns the status, with a note instead of a result', async () => {
    const h = harness(done, new Response('', { status: 500 }))
    const result = await h.cloudroom.status(target, token, remote, true)

    expect(result.status).toBe('completed')
    expect(result.summary).toContain('[resposta indisponível')
  })
  test('an oversized page does not hold the status back', async () => {
    const h = harness(done, { events: Array.from({ length: 257 }, (_, i) => say(i + 1, 'x')) })
    const result = await h.cloudroom.status(target, token, remote, true)

    expect(result.status).toBe('completed')
    expect(result.summary).toContain('[resposta indisponível')
  })
})

describe('Cloudroom states and uncertain sends', () => {
  test.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])(
    'an inherited key %s as state reads as unknown',
    async (state) => {
      const h = harness({ state, error: null })

      expect((await h.cloudroom.status(target, token, remote, false)).status).toBe('unknown')
    },
  )
  test('an uncertain prompt keeps the request id so it can be checked without resending', async () => {
    const h = harness(accepted(), new Response('', { status: 503 }), done)
    const sent = await h.cloudroom.launch(target, token, 'task', key)

    expect(sent).toEqual({ id: session, runId: run, status: 'unknown' })
    expect((await h.cloudroom.status(target, token, sent, false)).status).toBe('completed')
    expect(h.calls.map((c) => c.init.method)).toEqual(['POST', 'POST', 'GET'])
  })
  test('an uncertain follow-up keeps its request id too', async () => {
    const h = harness(new Response('', { status: 500 }))

    expect(await h.cloudroom.followUp!(target, token, remote, 'next', 'follow-1')).toEqual({
      id: session,
      runId: 'follow-1',
      status: 'unknown',
    })
  })
  test('a prompt refused after the session started is a rejection, sent once each', async () => {
    const h = harness(accepted(), new Response('', { status: 409 }))

    await expect(h.cloudroom.launch(target, token, 'task', key)).rejects.toBeInstanceOf(Rejected)
    expect(h.calls).toHaveLength(2)
  })
})
