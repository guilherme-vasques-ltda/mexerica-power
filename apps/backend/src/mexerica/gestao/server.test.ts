import { afterEach, expect, test } from 'bun:test'

import { config } from '@/config'

import { startGestaoServer } from './server'

const saved = { ...config.mexericaGestao }

afterEach(() => {
  Object.assign(config.mexericaGestao, saved)
})

test('off by default: no listener is opened', () => {
  config.mexericaGestao.enabled = false

  expect(startGestaoServer()).toBeUndefined()
})

test('on, but without its own address, it does not open on every interface', () => {
  Object.assign(config.mexericaGestao, {
    enabled: true,
    port: 0,
    listenHost: undefined,
    entry: null,
  })

  expect(startGestaoServer()).toBeUndefined()
})

test("the panel's origin among the app's passkey origins keeps the area closed", () => {
  const origins = [...config.webauthn.origins]

  config.webauthn.origins.push('https://panel.example.test')
  Object.assign(config.mexericaGestao, {
    enabled: true,
    port: 0,
    listenHost: '127.0.0.1',
    entry: { origin: 'https://panel.example.test', channelKeys: [Buffer.alloc(32)] },
  })
  try {
    expect(startGestaoServer()).toBeUndefined()
  } finally {
    config.webauthn.origins.splice(0, config.webauthn.origins.length, ...origins)
  }
})

test('an address that does not resolve leaves the area closed without stopping the server', () => {
  Object.assign(config.mexericaGestao, {
    enabled: true,
    port: 0,
    listenHost: 'gestao-network-missing.invalid',
    entry: null,
  })

  expect(startGestaoServer()).toBeUndefined()
})

const ENTRY = { origin: 'https://panel.example.test', channelKeys: [Buffer.alloc(32, 7)] }

test('on, but without a valid origin and channel key, it stays closed', () => {
  Object.assign(config.mexericaGestao, {
    enabled: true,
    port: 0,
    listenHost: '127.0.0.1',
    entry: null,
  })

  expect(startGestaoServer()).toBeUndefined()
})

test('on, it listens only on its own address and refuses an unsigned request', async () => {
  Object.assign(config.mexericaGestao, {
    enabled: true,
    port: 0,
    listenHost: '127.0.0.1',
    entry: ENTRY,
  })
  const server = startGestaoServer()

  try {
    expect(server?.hostname).toBe('127.0.0.1')
    const response = await fetch(`http://127.0.0.1:${String(server?.port)}/v1/me`)

    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  } finally {
    await server?.stop(true)
  }
})
