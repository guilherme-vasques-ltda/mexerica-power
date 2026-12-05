import { expect, test } from 'bun:test'

import { connectProviderSocket, keyInDoubt, settleKeyDoubt } from './provider-socket'

import type { OpenProviderSocket } from './provider-socket'

const silent: OpenProviderSocket = () => ({
  send: () => undefined,
  close: () => undefined,
  addEventListener: () => undefined,
})

async function failure(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected a failure')
}

test('a socket that never opens in time leaves the key in doubt', async () => {
  const error = await failure(connectProviderSocket(silent, 'k', 'm', 5))

  expect(keyInDoubt(error)).toBe(true)
})

test('a socket that cannot even be created leaves the key in doubt', async () => {
  const error = await failure(
    connectProviderSocket(
      () => {
        throw new Error('bad header')
      },
      'k',
      'm',
    ),
  )

  expect(keyInDoubt(error)).toBe(true)
})

test('a doubted failure asks the provider once and keeps its own refusal', async () => {
  const error = await failure(connectProviderSocket(silent, 'k', 'm', 5))
  let asked = 0

  expect(
    await failure(
      settleKeyDoubt(error, () => {
        asked += 1

        return Promise.resolve()
      }),
    ),
  ).toBe(error)
  expect(asked).toBe(1)
  await failure(
    settleKeyDoubt(new Error('other'), () => {
      asked += 1

      return Promise.resolve()
    }),
  )
  expect(asked).toBe(1)
})
