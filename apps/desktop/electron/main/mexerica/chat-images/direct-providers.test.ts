import assert from 'node:assert/strict'
import { test } from 'node:test'

import { directImageAdapters } from './direct-providers.ts'

import type { DirectImageRequest } from './provider-contract.ts'

const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='
const providers = [
  {
    provider: 'gemini',
    model: 'gemini-nano-banana-3',
    credential: 'google-paid-project',
    target:
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent',
  },
  {
    provider: 'meta',
    model: 'muse-image-2.0',
    credential: 'meta-image-key',
    target: 'https://api.meta.ai/v1/images/',
  },
  {
    provider: 'grok',
    model: 'grok-imagine-image-2.0',
    credential: 'grok-api-key',
    target: 'https://api.grok.com/v1/images/',
  },
] as const

function fixture(info: (typeof providers)[number], edit = false): DirectImageRequest {
  return {
    key: 'test-credential-not-real',
    model: info.model,
    prompt: 'Draw a paper kite',
    source: edit ? Buffer.from(png, 'base64') : null,
    signal: new AbortController().signal,
    evidence: {
      access: {
        provider: info.provider,
        credential: info.credential,
        model: info.model,
        operation: edit ? 'edit' : 'create',
      },
      payer: { id: 'payer', label: 'Fixture account' },
      quote: { revision: 'fixture-revision', usdMicros: 50_000 },
      consent: { payerId: 'payer', revision: 'fixture-revision', usdMicros: 50_000 },
    },
  }
}

for (const info of providers) {
  for (const edit of [false, true]) {
    const operation = edit ? 'edit' : 'create'

    test(`${info.provider} ${operation}: one official request and one clean image`, async () => {
      const input = fixture(info, edit)
      let calls = 0
      const result = await directImageAdapters[info.provider](input, (url, init) => {
        calls++
        assert.equal(
          String(url),
          info.provider === 'gemini'
            ? info.target
            : `${info.target}${edit ? 'edits' : 'generations'}`,
        )
        assert.equal(init?.redirect, 'error')
        assert.equal(init.signal, input.signal)
        const headers = new Headers(init.headers)
        const body = JSON.parse(String(init.body))

        if (info.provider === 'gemini') {
          assert.equal(headers.get('x-goog-api-key'), input.key)
          assert.deepEqual(body.generationConfig.responseModalities, ['IMAGE'])
          assert.equal(body.contents[0].parts[1]?.inlineData.data, edit ? png : undefined)

          return Promise.resolve(
            Response.json({
              candidates: [
                {
                  finishReason: 'STOP',
                  content: { parts: [{ inlineData: { data: png, mimeType: 'image/png' } }] },
                },
              ],
            }),
          )
        }
        assert.equal(headers.get('authorization'), `Bearer ${input.key}`)
        assert.equal(body.model, input.model)
        assert.equal(body.n, 1)
        assert.equal(body.response_format, 'b64_json')
        assert.equal(
          body.images?.[0]?.[info.provider === 'meta' ? 'image_url' : 'url'],
          edit ? `data:image/png;base64,${png}` : undefined,
        )
        if (info.provider === 'grok') assert.equal(body.quality, 'low')

        return Promise.resolve(Response.json({ data: [{ b64_json: png }] }))
      })

      assert.equal(calls, 1)
      assert.equal(result.ok, true)
    })
  }

  test(`${info.provider}: never sends without separate matching evidence`, async () => {
    const input = fixture(info)
    const noNetwork: typeof fetch = () => assert.fail('unexpected request')
    const invalid = [
      { ...input.evidence, access: { ...input.evidence.access, operation: 'edit' as const } },
      { ...input.evidence, access: { ...input.evidence.access, credential: 'voice' } },
      { ...input.evidence, payer: { ...input.evidence.payer, id: '' } },
      { ...input.evidence, quote: { ...input.evidence.quote, usdMicros: 0 } },
      { ...input.evidence, consent: { ...input.evidence.consent, usdMicros: 50_001 } },
    ]

    for (const evidence of invalid)
      assert.equal(
        (await directImageAdapters[info.provider]({ ...input, evidence }, noNetwork)).ok,
        false,
      )
  })

  test(`${info.provider}: receives cancellation without retry and does not follow remote outputs`, async () => {
    const input = fixture(info)
    let calls = 0
    const result = await directImageAdapters[info.provider](input, () => {
      calls++

      return Promise.resolve(Response.json({ data: [{ url: 'https://example.invalid/output' }] }))
    })

    assert.equal(result.ok, false)
    assert.equal(calls, 1)
    await assert.rejects(
      directImageAdapters[info.provider]({ ...input, signal: AbortSignal.abort() }, () =>
        assert.fail('unexpected request'),
      ),
    )
  })
}
