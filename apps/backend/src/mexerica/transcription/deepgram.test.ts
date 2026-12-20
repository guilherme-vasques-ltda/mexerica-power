import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { checkDeepgramKey, deepgramText, deepgramTranscribe } from './deepgram'

import type { Upstream } from '@/mexerica/voice/keys'

const KEY = 'dg-secret-key-0123456789abcdef'
const LEAK = 'provider says: account acme@example.test is out of credit'

const answer =
  (status: number, body: unknown = { err_msg: LEAK }): Upstream =>
  () =>
    Promise.resolve(new Response(JSON.stringify(body), { status }))

const file = () => ({
  size: 4,
  contentType: 'audio/ogg',
  body: new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3, 4]))
      controller.close()
    },
  }),
})

const DONE = {
  metadata: { duration: 41.2 },
  results: {
    channels: [{ detected_language: 'pt', alternatives: [{ transcript: 'bom dia a todos' }] }],
  },
}

const codeOf = async (run: Promise<unknown>) => {
  try {
    await run
  } catch (error) {
    expect((error as Error).message).not.toContain(KEY)
    expect((error as Error).message).not.toContain('acme')

    return error instanceof AppError ? error.code : 'not an app error'
  }

  return 'no error'
}

describe('the Deepgram client', () => {
  test('sends the file to Nova-3 with the key as a token and opts out of retention', async () => {
    const seen: { url: string; init: RequestInit }[] = []
    const upstream: Upstream = (url, init) => {
      seen.push({ url, init })

      return Promise.resolve(new Response(JSON.stringify(DONE), { status: 200 }))
    }

    expect(await deepgramTranscribe(KEY, file(), new AbortController().signal, upstream)).toEqual({
      text: 'bom dia a todos',
      language: 'pt',
      seconds: 42,
    })
    const url = new URL(seen[0]!.url)

    expect(url.origin + url.pathname).toBe('https://api.deepgram.com/v1/listen')
    expect(url.searchParams.get('model')).toBe('nova-3')
    expect(url.searchParams.get('mip_opt_out')).toBe('true')
    expect(url.searchParams.get('detect_language')).toBe('true')
    expect((seen[0]!.init.headers as Record<string, string>).Authorization).toBe(`Token ${KEY}`)
    expect(seen[0]!.init.redirect).toBe('error')
  })

  test('each refusal has its own code, and the provider text never passes on', async () => {
    const cases: [number, string][] = [
      [401, 'transcription_key_invalid'],
      [403, 'transcription_key_invalid'],
      [402, 'transcription_no_balance'],
      [429, 'transcription_provider_limited'],
      [413, 'transcription_file_too_large'],
      [400, 'transcription_media_invalid'],
      [415, 'transcription_media_invalid'],
      [500, 'transcription_provider_unreachable'],
    ]

    for (const [status, code] of cases) {
      const signal = new AbortController().signal

      expect(await codeOf(deepgramTranscribe(KEY, file(), signal, answer(status)))).toBe(code)
    }
  })

  test('a network failure is unreachable, and a timeout has its own code', async () => {
    const down: Upstream = () => Promise.reject(new Error(`socket closed ${KEY}`))
    const late: Upstream = (_url, init) =>
      Promise.reject(Object.assign(new Error('late'), { name: 'TimeoutError', init }))

    expect(await codeOf(deepgramTranscribe(KEY, file(), new AbortController().signal, down))).toBe(
      'transcription_provider_unreachable',
    )
    const timeout = AbortSignal.abort(new DOMException('late', 'TimeoutError'))

    expect(await codeOf(deepgramTranscribe(KEY, file(), timeout, late))).toBe(
      'transcription_timeout',
    )
  })

  test('a malformed answer is the provider failing, never an empty text', () => {
    expect(() => deepgramText({ results: {} })).toThrow()
    expect(
      deepgramText({ results: { channels: [{ alternatives: [{ transcript: '' }] }] } }),
    ).toEqual({ text: '', language: null, seconds: null })
    expect(
      deepgramText({
        results: { channels: [{ detected_language: '<b>', alternatives: [{ transcript: 'x' }] }] },
      }).language,
    ).toBeNull()
  })

  test('a key check reads only the status', async () => {
    expect(await checkDeepgramKey(KEY, answer(200, { projects: [{ name: 'acme' }] }))).toBe('ok')
    expect(await checkDeepgramKey(KEY, answer(401))).toBe('invalid')
    expect(await checkDeepgramKey(KEY, answer(403))).toBe('invalid')
    expect(await codeOf(checkDeepgramKey(KEY, answer(429)))).toBe('transcription_provider_limited')
    expect(await codeOf(checkDeepgramKey(KEY, answer(500)))).toBe(
      'transcription_provider_unreachable',
    )
  })
})
