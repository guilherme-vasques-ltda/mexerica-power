import { afterEach, expect, test } from 'bun:test'

import { mexericaPrivateRoomsConfig } from './mexerica-private-rooms'

const keys = [
  'MEXERICA_PRIVATE_ROOMS',
  'MEXERICA_PRIVATE_ROOMS_MAX_PACKET_KB',
  'MEXERICA_PRIVATE_ROOMS_MAX_PACKETS',
] as const
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

test('private rooms are on, with the built-in limits, unless the operator turns them off', () => {
  for (const key of keys) delete process.env[key]

  expect(mexericaPrivateRoomsConfig()).toEqual({
    enabled: true,
    maxPacketKb: 256,
    maxPackets: 100000,
  })
  process.env.MEXERICA_PRIVATE_ROOMS = 'false'
  expect(mexericaPrivateRoomsConfig().enabled).toBe(false)
})

test('the operator turns them on and sets the limits', () => {
  process.env.MEXERICA_PRIVATE_ROOMS = 'true'
  process.env.MEXERICA_PRIVATE_ROOMS_MAX_PACKET_KB = '128'
  process.env.MEXERICA_PRIVATE_ROOMS_MAX_PACKETS = '5000'

  expect(mexericaPrivateRoomsConfig()).toEqual({
    enabled: true,
    maxPacketKb: 128,
    maxPackets: 5000,
  })
})

test('the limits keep the built-in defaults while on and must stay in bounds', () => {
  process.env.MEXERICA_PRIVATE_ROOMS = 'true'
  delete process.env.MEXERICA_PRIVATE_ROOMS_MAX_PACKET_KB
  delete process.env.MEXERICA_PRIVATE_ROOMS_MAX_PACKETS

  expect(mexericaPrivateRoomsConfig()).toEqual({
    enabled: true,
    maxPacketKb: 256,
    maxPackets: 100000,
  })
  process.env.MEXERICA_PRIVATE_ROOMS_MAX_PACKET_KB = '15'
  expect(() => mexericaPrivateRoomsConfig()).toThrow()
  process.env.MEXERICA_PRIVATE_ROOMS_MAX_PACKET_KB = '4096'
  process.env.MEXERICA_PRIVATE_ROOMS_MAX_PACKETS = '99'
  expect(() => mexericaPrivateRoomsConfig()).toThrow()
})

test('while it is off, a bad value elsewhere never stops the server from starting', () => {
  process.env.MEXERICA_PRIVATE_ROOMS = 'false'
  process.env.MEXERICA_PRIVATE_ROOMS_MAX_PACKET_KB = 'muito'
  process.env.MEXERICA_PRIVATE_ROOMS_MAX_PACKETS = '-1'

  expect(mexericaPrivateRoomsConfig().enabled).toBe(false)
  process.env.MEXERICA_PRIVATE_ROOMS = 'true'
  expect(() => mexericaPrivateRoomsConfig()).toThrow()
})
