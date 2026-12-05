import { describe, expect, test } from 'bun:test'

import { createTranscript, readTranscript, requestUpload, signedUploadUrl } from './mamute'

const API = 'https://api.example.test'
const HOSTS = ['uploads.example.test']
const AMZ_SIG = 'a'.repeat(64)
const SIGNED = `https://uploads.example.test/in/uploads/abc?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDEXAMPLE000000%2F20261205%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20261205T000000Z&X-Amz-Expires=3600&X-Amz-SignedHeaders=host&X-Amz-Signature=${AMZ_SIG}`
const GOOG = `https://uploads.example.test/x?X-Goog-Algorithm=GOOG4-RSA-SHA256&X-Goog-Credential=svc%40project.iam.gserviceaccount.com%2F20261205%2Fauto%2Fstorage%2Fgoog4_request&X-Goog-Date=20261205T000000Z&X-Goog-Expires=900&X-Goog-SignedHeaders=content-type%3Bhost&X-Goog-Signature=${'0f'.repeat(256)}`

function provider(answers: [number, unknown][]) {
  const seen: { url: string; init: RequestInit }[] = []
  const upstream = (url: string, init: RequestInit) => {
    seen.push({ url, init })
    const [status, body] = answers.shift() ?? [500, null]

    return Promise.resolve(new Response(JSON.stringify(body), { status }))
  }

  return { seen, upstream }
}

describe('signed upload links', () => {
  test('only https on 443 to a listed host, signed, without credentials', () => {
    expect(signedUploadUrl(SIGNED, HOSTS).hostname).toBe('uploads.example.test')
    expect(signedUploadUrl(SIGNED.replace('.test/', '.test:443/'), HOSTS).port).toBe('')
    for (const bad of [
      SIGNED.replace('https:', 'http:'),
      SIGNED.replace('.test/', '.test:8443/'),
      SIGNED.replace('uploads.', 'evil.'),
      SIGNED.replace('https://', 'https://u:p@'),
      SIGNED.split('?')[0],
      `${SIGNED}#x`,
      'https://uploads.example.test.evil.test/in?sig=1',
      'https://uploads.example.test/in?anything=1',
      SIGNED.replace(`X-Amz-Signature=${AMZ_SIG}`, 'X-Amz-Signature='),
      SIGNED.replace(AMZ_SIG, 'A'.repeat(64)),
      SIGNED.replace(AMZ_SIG, 'a'.repeat(63)),
      SIGNED.replace('AWS4-HMAC-SHA256', 'AWS4-HMAC-SHA1'),
      SIGNED.replace('AWS4-HMAC-SHA256', 'GOOG4-RSA-SHA256'),
      SIGNED.replace('%2Fs3%2F', '%2Fiam%2F'),
      SIGNED.replace('aws4_request', 'aws5_request'),
      SIGNED.replace(
        'X-Amz-Credential=AKIDEXAMPLE000000%2F20261205',
        'X-Amz-Credential=AKIDEXAMPLE000000%2F20261204',
      ),
      SIGNED.replace('X-Amz-Date=20261205T000000Z', 'X-Amz-Date=2026-12-05'),
      SIGNED.replace('X-Amz-Expires=3600', 'X-Amz-Expires=0'),
      SIGNED.replace('X-Amz-Expires=3600', 'X-Amz-Expires=604801'),
      SIGNED.replace('X-Amz-Expires=3600', 'X-Amz-Expires=1e3'),
      SIGNED.replace('X-Amz-SignedHeaders=host', 'X-Amz-SignedHeaders=content-type'),
      SIGNED.replace('X-Amz-SignedHeaders=host', 'X-Amz-SignedHeaders=Host'),
      `${SIGNED}&X-Amz-Signature=${AMZ_SIG}`,
      SIGNED.replace('&X-Amz-Credential=', '&X-Amz-Nope='),
      SIGNED.replace('&X-Amz-SignedHeaders=host', ''),
      GOOG.replace('GOOG4-RSA-SHA256', 'GOOG4-HMAC-SHA256'),
      GOOG.replace('0f'.repeat(256), '0f'.repeat(127)),
      GOOG.replace('0f'.repeat(256), 'zz'.repeat(256)),
      GOOG.replace('%2Fstorage%2F', '%2Fs3%2F'),
      SIGNED.replace(/X-Amz-/g, 'X-Goog-'),
      'nope',
      7,
    ]) {
      expect(() => signedUploadUrl(bad, HOSTS)).toThrow('unexpected upload link')
    }
    expect(() => signedUploadUrl(SIGNED, [])).toThrow('unexpected upload link')
    expect(signedUploadUrl(GOOG, HOSTS).hostname).toBe('uploads.example.test')
  })
})

describe('the provider client', () => {
  test('asks for an upload with the key as is and no redirect, and checks the link', async () => {
    const { seen, upstream } = provider([
      [200, { data: { uploadUrl: SIGNED, uploadKey: 'in/uploads/abc', expiresIn: 3600 } }],
    ])
    const upload = await requestUpload(API, 'mamute-key', HOSTS, upstream)

    expect(upload.uploadKey).toBe('in/uploads/abc')
    expect(upload.uploadUrl).toBe(SIGNED)
    expect(Object.isFrozen(upload)).toBe(true)
    expect(seen[0]!.url).toBe(`${API}/v1/transcripts/upload`)
    expect(seen[0]!.init.method).toBe('POST')
    expect(new Headers(seen[0]!.init.headers).get('Authorization')).toBe('mamute-key')
    expect(seen[0]!.init.redirect).toBe('error')
  })

  test('a link to another host is refused before anything else happens', async () => {
    const { upstream } = provider([
      [200, { data: { uploadUrl: 'https://evil.test/x?sig=1', uploadKey: 'in/uploads/abc' } }],
    ])

    await expect(requestUpload(API, 'k', HOSTS, upstream)).rejects.toMatchObject({
      code: 'transcription_upload_refused',
    })
  })

  test('creates without waiting and reads pending, done and failed results', async () => {
    const { seen, upstream } = provider([
      [202, { data: { id: 'abc-1', status: 'queued' } }],
      [200, { data: { id: 'abc-1', status: 'processing' } }],
      [
        200,
        {
          data: { id: 'abc-1', status: 'done', text: 'olá', language: 'pt', durationSeconds: 41.2 },
        },
      ],
      [200, { data: { id: 'abc-2', status: 'error', error: 'insufficient_balance: top up' } }],
    ])

    expect(await createTranscript(API, 'k', 'in/uploads/abc', upstream)).toEqual({
      status: 'pending',
      id: 'abc-1',
    })
    expect(JSON.parse(seen[0]!.init.body as string)).toEqual({ uploadKey: 'in/uploads/abc' })
    expect(seen[0]!.url).toBe(`${API}/v1/transcripts?wait=false`)
    expect(await readTranscript(API, 'k', 'abc-1', upstream)).toEqual({
      status: 'pending',
      id: 'abc-1',
    })
    expect(await readTranscript(API, 'k', 'abc-1', upstream)).toEqual({
      status: 'done',
      id: 'abc-1',
      text: 'olá',
      language: 'pt',
      seconds: 42,
    })
    expect(await readTranscript(API, 'k', 'abc-2', upstream)).toEqual({
      status: 'failed',
      id: 'abc-2',
      reason: 'insufficient_balance',
    })
  })

  test('a bad key, no balance or a provider failure become typed errors', async () => {
    for (const [status, code] of [
      [401, 'transcription_key_invalid'],
      [402, 'transcription_no_balance'],
      [500, 'transcription_provider_unreachable'],
    ] as const) {
      const { upstream } = provider([[status, {}]])

      await expect(createTranscript(API, 'k', 'in/x', upstream)).rejects.toMatchObject({ code })
    }
    await expect(readTranscript(API, 'k', '../keys', provider([]).upstream)).rejects.toMatchObject({
      code: 'transcription_provider_unreachable',
    })
  })

  test('another transcript, an unknown state or a malformed answer is an error, never pending', async () => {
    for (const body of [
      { data: { id: 'other-1', status: 'done', text: 'texto de outra pessoa' } },
      { data: { id: 'abc-1', status: 'weird' } },
      { data: { id: 'abc-1' } },
      { nope: true },
      'not json',
    ]) {
      await expect(
        readTranscript(API, 'k', 'abc-1', provider([[200, body]]).upstream),
      ).rejects.toMatchObject({ code: 'transcription_provider_unreachable' })
    }
    await expect(
      createTranscript(
        API,
        'k',
        'in/x',
        provider([[202, { data: { status: 'queued' } }]]).upstream,
      ),
    ).rejects.toMatchObject({ code: 'transcription_provider_unreachable' })
  })

  test('an oversized answer is refused while it is read, with or without a declared length', async () => {
    const huge = () =>
      new ReadableStream({
        start(controller) {
          for (let i = 0; i < 10; i++) controller.enqueue(new Uint8Array(1024 * 1024))
          controller.close()
        },
      })

    await expect(
      readTranscript(API, 'k', 'abc-1', () => Promise.resolve(new Response(huge()))),
    ).rejects.toMatchObject({ code: 'transcription_provider_unreachable' })
    await expect(
      readTranscript(API, 'k', 'abc-1', () =>
        Promise.resolve(
          new Response('{}', { headers: { 'Content-Length': String(64 * 1024 * 1024) } }),
        ),
      ),
    ).rejects.toMatchObject({ code: 'transcription_provider_unreachable' })
  })
})
