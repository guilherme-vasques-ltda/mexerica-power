import { afterEach, expect, setSystemTime, test } from 'bun:test'

import { streamRelay } from './stream-relay'

import type { TunnelBus } from './bus'

const START = Date.UTC(2026, 11, 22)
const bus = { publish: () => Promise.resolve(1) } as unknown as TunnelBus

afterEach(() => {
  setSystemTime()
})

test('an open terminal keeps the computer in use until it closes, silent or not', () => {
  setSystemTime(START)
  const streams = new Map([['t', { purpose: 'terminal' }]])
  const relay = streamRelay(bus, streams, { send: () => {} })

  setSystemTime(START + 60_000)
  expect(relay.usedAt()).toBe(START + 60_000)
  streams.delete('t')
  setSystemTime(START + 120_000)
  expect(relay.usedAt()).toBe(START + 60_000)
})

test('a silent stream of another kind does not', () => {
  setSystemTime(START)
  const relay = streamRelay(
    bus,
    new Map([
      ['c', { purpose: 'control' }],
      ['v', { purpose: 'vnc' }],
    ]),
    {
      send: () => {},
    },
  )

  setSystemTime(START + 60_000)
  expect(relay.usedAt()).toBe(START)
})
