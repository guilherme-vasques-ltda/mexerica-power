import { expect, test } from 'bun:test'

import {
  connectProviderSocket,
  googleLiveTarget,
  keyInDoubt,
  openaiLiveTarget,
  providerSocketError,
  settleKeyDoubt,
  socketText,
} from './provider-socket'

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
  const error = await failure(connectProviderSocket(silent, openaiLiveTarget('k'), 5))

  expect(keyInDoubt(error)).toBe(true)
})

test('a socket that cannot even be created leaves the key in doubt', async () => {
  const error = await failure(
    connectProviderSocket(() => {
      throw new Error('bad header')
    }, googleLiveTarget('k')),
  )

  expect(keyInDoubt(error)).toBe(true)
})

test('a doubted failure asks the provider once and keeps its own refusal', async () => {
  const error = await failure(connectProviderSocket(silent, openaiLiveTarget('k'), 5))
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

test('the live sockets carry the key only in a header, never in the URL', () => {
  const key = 'fixture-key-0123456789abcdefghij'
  const openai = openaiLiveTarget(key)
  const google = googleLiveTarget(key)

  expect(openai).toEqual({
    url: 'wss://api.openai.com/v1/live/sessions',
    headers: { Authorization: `Bearer ${key}` },
  })
  expect(google.headers).toEqual({ 'x-goog-api-key': key })
  expect(google.url).toBe(
    'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent',
  )
  expect(new URL(google.url).search).toBe('')
  expect(new URL(openai.url).search).toBe('')
})

test('a GPT-Live error names the voice or model it refused, and never shows its text', () => {
  const read = (error: object) => providerSocketError({ error })

  expect(read({ type: 'invalid_request_error', param: 'session.voice' }).code).toBe(
    'voice_voice_unavailable',
  )
  expect(read({ type: 'invalid_request_error', param: 'session.audio.output.voice' }).code).toBe(
    'voice_voice_unavailable',
  )
  expect(read({ type: 'invalid_request_error', param: 'session.model' }).code).toBe(
    'voice_model_unavailable',
  )
  expect(read({ code: 'model_not_found' }).code).toBe('voice_model_unavailable')
  expect(read({ code: 'rate_limit_exceeded' }).code).toBe('voice_provider_limited')
  expect(keyInDoubt(read({ code: 'invalid_api_key' }))).toBe(true)
  const other = read({ code: 'server_error', param: 'session.voices_x', message: 'echo key' })

  expect(other.code).toBe('voice_provider_unreachable')
  expect(other.message).not.toContain('echo')
  expect(providerSocketError({ error: 'text' }).code).toBe('voice_provider_unreachable')
})

test('a frame reads as text whether it came as text or as binary', () => {
  const json = '{"setupComplete":{}}'

  expect(socketText(json)).toBe(json)
  expect(socketText(new TextEncoder().encode(json).buffer)).toBe(json)
  expect(socketText(Buffer.from(json))).toBe(json)
  expect(socketText(undefined)).toBeUndefined()
  expect(socketText({})).toBeUndefined()
})
