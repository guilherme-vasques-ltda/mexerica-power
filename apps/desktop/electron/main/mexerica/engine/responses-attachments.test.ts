import assert from 'node:assert/strict'
import test from 'node:test'

import { encodePcm16Wav } from '../skyberga/voice/wav.ts'

import { withResponsesAttachments } from './responses-attachments.ts'
import {
  audio,
  options,
  pdf,
  pdfBytes,
  route,
  scope,
  source,
  wavBytes,
} from './test-responses-attachments.ts'

import type { Selection } from './responses-attachments.ts'

test('uses transient inline PDF and audio parts for the confirmed OpenAI turn', async () => {
  const input = options()
  let captured: { store: false; input: readonly unknown[] } | undefined
  const result = await withResponsesAttachments(input, async (media) => {
    captured = media
    const [message] = media.input

    assert.equal(media.store, false)
    assert.equal(media.model, route.model)
    assert.deepEqual(
      message.content.filter(({ type }) => type !== 'input_text'),
      [
        {
          type: 'input_file',
          filename: 'attachment-1.pdf',
          file_data: `data:application/pdf;base64,${pdfBytes.toString('base64')}`,
        },
        {
          type: 'input_audio',
          audio_url: `data:audio/wav;base64,${Buffer.from(wavBytes).toString('base64')}`,
        },
      ],
    )
    assert.doesNotMatch(
      JSON.stringify(media),
      /local-document|local-recording|version-1|file_id|previous_response_id/u,
    )

    return {
      value: 'Resposta',
      evidence: [
        { attachment: 1, kind: 'pdf', page: 2, excerpt: 'Resumo' },
        { attachment: 2, kind: 'audio', startMs: 100, endMs: 400, excerpt: 'Faixa' },
      ],
    }
  })

  assert.deepEqual(captured?.input, [{ role: 'user', content: [] }])
  assert.equal(result.value, 'Resposta')
  assert.deepEqual(result.coverage, [
    {
      id: pdf.id,
      submitted: pdf.range,
      status: 'partial',
      evidence: [{ kind: 'pdf', page: 4, excerpt: 'Resumo' }],
    },
    {
      id: audio.id,
      submitted: audio.range,
      status: 'partial',
      evidence: [{ kind: 'audio', startMs: 1600, endMs: 1900, excerpt: 'Faixa' }],
    },
  ])
  assert.doesNotMatch(JSON.stringify(result), /base64/u)
})

test('rejects routes that are not the exact official endpoint with an eligible model and key', async () => {
  for (const changed of [
    { protocol: 'openai-chat' },
    { baseUrl: 'https://other.invalid/v1' },
    { baseUrl: 'https://api.openai.com/v1?query' },
    { baseUrl: 'https://api.openai.com/other' },
    { credentials: 'chatgpt-login' },
    { provider: 'compatible' },
    { model: 'gpt-6.1-terra' },
  ]) {
    const input = options()

    await assert.rejects(
      withResponsesAttachments(
        {
          ...input,
          route: { ...route, ...changed },
          resolve: async () => assert.fail('unauthorized read'),
        },
        async () => assert.fail('unauthorized dispatch'),
      ),
      { code: 'unsupported' },
    )
  }
})

test('requires single-use consent for the exact scope and ordered immutable selections', async () => {
  const input = options()

  for (const override of [
    { consent: undefined },
    { scope: { ...scope, account: 'account-2' } },
    { scope: { ...scope, conversation: 'conversation-2' } },
    { scope: { ...scope, connectionRevision: 'revision-2' } },
    { scope: { ...scope, turn: 'turn-2' } },
    { selections: [audio, pdf] },
    { selections: [{ ...pdf, version: 'changed' }, audio] },
    { selections: [{ ...pdf, range: { ...pdf.range, lastPage: 5 } }, audio] },
  ]) {
    await assert.rejects(
      withResponsesAttachments(
        {
          ...input,
          ...override,
          resolve: async () => assert.fail('unconfirmed selection'),
        },
        async () => assert.fail('unconfirmed dispatch'),
      ),
      { code: 'consent_required' },
    )
  }

  await withResponsesAttachments(input, async () => ({ value: 1 }))
  await assert.rejects(
    withResponsesAttachments(input, async () => assert.fail('replay')),
    {
      code: 'consent_required',
    },
  )
})

test('rejects wrong source versions, changed ranges, deletion and revocation without dispatch', async () => {
  const badSources = [
    null,
    { ...source(pdf, pdfBytes), version: 'old' },
    { ...source(pdf, pdfBytes), range: { ...pdf.range, lastPage: 7 } },
    {
      ...source(pdf, pdfBytes),
      check: (() => {
        let checks = 0

        return () => {
          if (++checks > 1) throw new Error('removed while preparing')
        }
      })(),
    },
  ]

  for (const asset of badSources) {
    await assert.rejects(
      withResponsesAttachments(
        {
          ...options([pdf]),
          resolve: async () => asset,
        },
        async () => assert.fail('removed or changed file was sent'),
      ),
      { code: 'unavailable' },
    )
  }
})

test('rejects unsupported or mismatched bytes, over-limit reads, and too-long audio', async () => {
  const invalid = [
    { selection: pdf, asset: source(pdf, Buffer.from('not a PDF')), code: 'invalid_media' },
    { selection: audio, asset: source(audio, Buffer.from('not a WAV')), code: 'invalid_media' },
    {
      selection: audio,
      asset: source(audio, encodePcm16Wav(new Int16Array(100), 16_000)),
      code: 'invalid_media',
    },
    { selection: pdf, asset: { ...source(pdf, pdfBytes), size: 4 }, code: 'invalid_media' },
    {
      selection: pdf,
      asset: {
        ...source(pdf, pdfBytes),
        size: 25_000_001,
        open: () => assert.fail('limit is enforced before read'),
      },
      code: 'limit',
    },
    {
      selection: { ...audio, range: { ...audio.range, endMs: 1_201_501, durationMs: 1_201_501 } },
      asset: null,
      code: 'limit',
    },
  ]

  for (const { selection, asset, code } of invalid) {
    await assert.rejects(
      withResponsesAttachments(
        {
          ...options([selection]),
          resolve: async () => asset,
        },
        async () => assert.fail('invalid file was sent'),
      ),
      { code },
    )
  }
})

test('bounds the combined size before any bytes are opened', async () => {
  await assert.rejects(
    withResponsesAttachments(
      {
        ...options(),
        resolve: async (_scope, selection) => ({
          ...source(selection, pdfBytes),
          size: 13_000_000,
          open: () => assert.fail('bytes were opened before validating the combined size'),
        }),
      },
      async () => assert.fail('oversize dispatch'),
    ),
    { code: 'limit' },
  )
})

test('does not treat submitted media or invalid evidence as proof of reading it', async () => {
  const wholePdf: Selection = { ...pdf, range: { ...pdf.range, firstPage: 1, lastPage: 7 } }
  const result = await withResponsesAttachments(
    {
      ...options([wholePdf, audio]),
      resolve: async (_scope, selection) =>
        selection.id === pdf.id ? source(wholePdf, pdfBytes) : source(audio, wavBytes),
    },
    async () => ({
      value: 'answer',
      evidence: [
        { attachment: 1, kind: 'pdf', page: 8, excerpt: 'outside' },
        { attachment: 1, kind: 'pdf', page: 2, excerpt: 'valid' },
        { attachment: 2, kind: 'audio', startMs: -1, endMs: 400, excerpt: 'outside' },
        { attachment: 2, kind: 'audio', startMs: 0, endMs: 1001, excerpt: 'outside' },
        { attachment: 3, kind: 'pdf', page: 1, excerpt: 'not attached' },
      ],
    }),
  )

  assert.deepEqual(result.coverage, [
    {
      id: pdf.id,
      submitted: wholePdf.range,
      status: 'unknown',
      evidence: [{ kind: 'pdf', page: 2, excerpt: 'valid' }],
    },
    { id: audio.id, submitted: audio.range, status: 'partial', evidence: [] },
  ])
})

test('forgets media on dispatch failure and does not allow retry with the same consent', async () => {
  const input = options()
  let captured: { input: readonly unknown[] } | undefined

  await assert.rejects(
    withResponsesAttachments(input, async (media) => {
      captured = media
      throw new Error('mock interrupted')
    }),
    /mock interrupted/u,
  )
  assert.deepEqual(captured?.input, [{ role: 'user', content: [] }])
  const replay = withResponsesAttachments(input, async () => assert.fail('replayed'))

  await assert.rejects(replay, { code: 'consent_required' })
})

test('cancels stalled reads and never dispatches after cancellation', async () => {
  const controller = new AbortController()
  let reads = 0
  const result = withResponsesAttachments(
    {
      ...options([pdf]),
      signal: controller.signal,
      resolve: async () => ({
        ...source(pdf, pdfBytes),
        open: () =>
          new ReadableStream(
            {
              pull: () => controller.abort(),
              cancel: () => {
                reads++
              },
            },
            { highWaterMark: 0 },
          ),
      }),
    },
    async () => assert.fail('cancelled dispatch'),
  )

  await assert.rejects(result, { name: 'AbortError' })
  assert.equal(reads, 1)
})
