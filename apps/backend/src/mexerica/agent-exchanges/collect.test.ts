import { describe, expect, test } from 'bun:test'

import { parseMessageMetadata, systemSender } from '@/lib/agent/message-metadata'

import { collectExchange } from './collect'
import { undeliveredMark } from './undelivered-mark'

import type { ExchangeSide } from './collect'
import type { AgentMessage } from '@/lib/agent/db'

const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 0, minute))

const got = (messageId: string, from: string, minute: number, extra = {}) =>
  ({
    messageId,
    parts: [{ type: 'text', text: `texto ${messageId}` }],
    createdAt: at(minute),
    metadata: { sourceSessionId: from, sentAt: at(minute).toISOString() },
    ...extra,
  }) as unknown as AgentMessage

const receipt = (messageId: string, threadId: string, output: (value: object) => unknown) => ({
  toolName: 'send_message_to_thread',
  state: 'output-available',
  input: { threadId, prompt: `pedido ${messageId}` },
  output: output({ status: 'started', threadId, messageId }),
})

const reply = (minute: number, ...parts: unknown[]) =>
  ({ messageId: `r${String(minute)}`, parts, createdAt: at(minute) }) as unknown as AgentMessage

const side = (sessionId: string, patch: Partial<ExchangeSide> = {}): ExchangeSide => ({
  sessionId,
  received: [],
  sent: [],
  undelivered: new Set(),
  waiting: new Set(),
  ...patch,
})

describe('collectExchange', () => {
  test('reads a receipt in every stored shape and counts a repeated one once', () => {
    const shapes = [
      (value: object) => value,
      (value: object) => JSON.stringify(value),
      (value: object) => [{ type: 'text', text: JSON.stringify(value) }],
      (value: object) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] }),
    ]
    const parts = shapes.map((shape, i) => receipt(`m${String(i)}`, 'b', shape))
    const entries = collectExchange(
      side('a', { sent: [reply(2, ...parts), reply(3, parts[0])] }),
      side('b'),
    )

    expect(entries.map((e) => e.messageId)).toEqual(['m0', 'm1', 'm2', 'm3'])
    expect(entries.every((e) => e.state === 'unconfirmed')).toBe(true)
  })

  test('the recipient copy wins over a bare receipt, a late answer sorts where it belongs', () => {
    const a = side('a', {
      received: [got('volta', 'b', 90)],
      sent: [
        reply(
          1,
          receipt('ida', 'b', (v) => v),
        ),
      ],
    })
    const b = side('b', { received: [got('ida', 'a', 1)] })

    for (const entries of [collectExchange(a, b), collectExchange(b, a)])
      expect(entries.map((e) => [e.messageId, e.state])).toEqual([
        ['ida', 'delivered'],
        ['volta', 'delivered'],
      ])
  })

  test('a copy on screen is not delivery while it waits, or once said never to have run', () => {
    const state = (a: Partial<ExchangeSide>, b: Partial<ExchangeSide>) =>
      collectExchange(side('a', a), side('b', { received: [got('ida', 'a', 1)], ...b }))[0]?.state

    expect(state({}, {})).toBe('delivered')
    expect(state({}, { waiting: new Set(['ida']) })).toBe('unconfirmed')
    expect(state({ undelivered: new Set(['ida']) }, {})).toBe('undelivered')
  })

  test('a failed call, a send to a third conversation and removed text show nothing', () => {
    const entries = collectExchange(
      side('a', {
        sent: [
          reply(1, { ...receipt('falhou', 'b', (v) => v), state: 'output-error' }),
          reply(
            2,
            receipt('outro', 'c', (v) => v),
          ),
        ],
      }),
      side('b', { received: [got('apagado', 'a', 3, { moderationRemovedAt: at(4) })] }),
    )

    expect(entries.map((e) => [e.messageId, e.text])).toEqual([['apagado', '']])
  })
})

test('only a notice about a message that never ran keeps its id', () => {
  const stored = (reason: string) =>
    parseMessageMetadata({
      ...systemSender('nuphos', 'Nuphos'),
      ...undeliveredMark(reason, 'm1'),
    })?.mexericaUndeliveredId

  expect(stored('did not run: the thread no longer exists.')).toBe('m1')
  expect(stored('was not sent: the computer did not reconnect.')).toBe('m1')
  expect(stored('could not finish: it stopped')).toBeUndefined()
  expect(stored('was cut off: the runtime restarted')).toBeUndefined()
})
