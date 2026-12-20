import { expect, test } from 'bun:test'

import { preflightReserve } from './voice-reserve'

const refused = (code: string) => Object.assign(new Error('resolver fixture'), { code })

test('only an explicit temporary resolver failure of the official primary proves no HTTP was sent', async () => {
  const lookedUp: string[] = []
  const live = new AbortController()
  const check = preflightReserve((host) => {
    lookedUp.push(host)

    return Promise.reject(refused('EAI_AGAIN'))
  })

  expect(await check('xai', live.signal)).toBe(true)
  expect(await check('meta', live.signal)).toBe(false)
  expect(lookedUp).toEqual(['api.x.ai'])

  for (const code of ['ENOTFOUND', 'ECONNRESET', 'ETIMEDOUT', 'CERT_HAS_EXPIRED']) {
    expect(await preflightReserve(() => Promise.reject(refused(code)))('xai', live.signal)).toBe(
      false,
    )
  }
  expect(await preflightReserve(() => Promise.resolve('resolved'))('xai', live.signal)).toBe(false)
})

test('cancelling a request discards even a proven no-send result', async () => {
  const live = new AbortController()
  const check = preflightReserve(() => {
    live.abort()

    return Promise.reject(refused('EAI_AGAIN'))
  })

  expect(await check('xai', live.signal)).toBe(false)
})
