import { afterEach, expect, test } from 'bun:test'

import { config } from '@/config'

import { startGestaoServer } from './server'

const saved = { ...config.mexericaGestao }

afterEach(() => {
  Object.assign(config.mexericaGestao, saved)
})

test('off by default: no listener is opened', () => {
  config.mexericaGestao.enabled = false

  expect(startGestaoServer({ hostname: '127.0.0.1' })).toBeUndefined()
})

test('on, it listens on its own port and refuses a request without the Access proofs', async () => {
  Object.assign(config.mexericaGestao, { enabled: true, port: 0, access: null })
  const server = startGestaoServer({ hostname: '127.0.0.1' })

  try {
    const response = await fetch(`http://127.0.0.1:${String(server?.port)}/v1/me`)

    expect(response.status).toBe(403)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  } finally {
    await server?.stop(true)
  }
})
