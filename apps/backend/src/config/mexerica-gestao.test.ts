import { afterEach, describe, expect, test } from 'bun:test'

import { mexericaGestaoConfig } from './mexerica-gestao'

const keys = [
  'MEXERICA_GESTAO_ENABLED',
  'MEXERICA_GESTAO_PEOPLE_ENABLED',
  'MEXERICA_GESTAO_PAGES_ENABLED',
  'MEXERICA_GESTAO_ORIGIN',
  'MEXERICA_GESTAO_CHANNEL_SECRET',
  'MEXERICA_GESTAO_CHANNEL_SECRET_PREVIOUS',
  'MEXERICA_GESTAO_AUDIT_TERM_KEY',
  'MEXERICA_GESTAO_PORT',
  'MEXERICA_GESTAO_LISTEN_HOST',
]
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
const KEY = 'ab'.repeat(32)
const OLD = 'cd'.repeat(40)

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

const reset = () => {
  for (const key of keys) delete process.env[key]
}

describe('mexericaGestaoConfig', () => {
  test('off, with nothing to answer, by default', () => {
    reset()

    expect(mexericaGestaoConfig()).toEqual({
      enabled: false,
      peopleEnabled: false,
      pagesEnabled: false,
      port: 3010,
      listenHost: undefined,
      entry: null,
    })
  })

  test('the entry is ready only with an https origin and a key of at least 32 bytes', () => {
    reset()
    process.env.MEXERICA_GESTAO_ORIGIN = 'https://panel.example.test'
    process.env.MEXERICA_GESTAO_CHANNEL_SECRET = KEY

    expect(mexericaGestaoConfig().entry).toEqual({
      origin: 'https://panel.example.test',
      channelKeys: [Buffer.from(KEY, 'hex')],
    })
    for (const [name, value] of [
      ['MEXERICA_GESTAO_ORIGIN', 'http://panel.example.test'],
      ['MEXERICA_GESTAO_ORIGIN', 'https://panel.example.test/'],
      ['MEXERICA_GESTAO_ORIGIN', 'https://panel.example.test/path'],
      ['MEXERICA_GESTAO_ORIGIN', 'not a url'],
      ['MEXERICA_GESTAO_CHANNEL_SECRET', 'ab'.repeat(31)],
      ['MEXERICA_GESTAO_CHANNEL_SECRET', 'not-hex'.repeat(10)],
      ['MEXERICA_GESTAO_CHANNEL_SECRET', ''],
    ] as const) {
      const before = process.env[name]

      process.env[name] = value
      expect(mexericaGestaoConfig().entry).toBeNull()
      process.env[name] = before
    }
  })

  test('while rotating, the previous key is accepted after the current one', () => {
    reset()
    process.env.MEXERICA_GESTAO_ORIGIN = 'https://panel.example.test'
    process.env.MEXERICA_GESTAO_CHANNEL_SECRET = KEY
    process.env.MEXERICA_GESTAO_CHANNEL_SECRET_PREVIOUS = OLD

    expect(mexericaGestaoConfig().entry?.channelKeys).toEqual([
      Buffer.from(KEY, 'hex'),
      Buffer.from(OLD, 'hex'),
    ])
  })

  test('a term key of its own is kept apart from the channel keys; a malformed one closes the entry', () => {
    reset()
    process.env.MEXERICA_GESTAO_ORIGIN = 'https://panel.example.test'
    process.env.MEXERICA_GESTAO_CHANNEL_SECRET = KEY
    process.env.MEXERICA_GESTAO_AUDIT_TERM_KEY = 'ef'.repeat(32)

    expect(mexericaGestaoConfig().entry?.termKey).toEqual(Buffer.from('ef'.repeat(32), 'hex'))
    process.env.MEXERICA_GESTAO_AUDIT_TERM_KEY = 'ef'.repeat(10)
    expect(mexericaGestaoConfig().entry).toBeNull()
  })
})
