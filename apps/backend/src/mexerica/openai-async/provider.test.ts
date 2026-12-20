import { randomUUID } from 'node:crypto'

import { expect, test } from 'bun:test'

import {
  ARTIFACT_SECONDS,
  MAX_COST_MICROS_PER_ITEM,
  MAX_INPUT_BYTES,
  MAX_OUTPUT_TOKENS,
  MODEL,
  submission,
} from './contract'
import { isPrivateOpenAIRequest } from './privacy'
import { batchResults, openAIProvider } from './provider'

const key = ['sk', 'local', 'only', 'fixture', 'value'].join('-')

test('Batch submits pinned, bounded text-only Responses and expires all provider files', async () => {
  const captures: RequestInit[] = []
  const upstream = ((_url: string, init: RequestInit) => {
    expect(isPrivateOpenAIRequest()).toBe(true)
    captures.push(init)

    return Promise.resolve(
      Response.json(
        captures.length === 1 ? { id: 'file-local' } : { id: 'batch_local', status: 'validating' },
      ),
    )
  }) as typeof fetch
  const provider = openAIProvider(key, upstream)
  const file = await provider.upload(['one', 'two'])

  await provider.batch(file)
  const upload = captures[0]?.body
  const batch = captures[1]?.body

  if (!(upload instanceof FormData) || typeof batch !== 'string')
    throw new Error('Invalid requests')
  expect(upload.get('purpose')).toBe('batch')
  expect(upload.get('expires_after[seconds]')).toBe(String(ARTIFACT_SECONDS))
  const source = upload.get('file')

  if (!(source instanceof Blob)) throw new Error('Missing upload')
  expect(
    (await source.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line)),
  ).toEqual(
    ['one', 'two'].map((text, index) => ({
      custom_id: `item-${String(index)}`,
      method: 'POST',
      url: '/v1/responses',
      body: {
        input: text,
        model: MODEL,
        tools: [],
        max_output_tokens: MAX_OUTPUT_TOKENS,
        service_tier: 'default',
        store: false,
      },
    })),
  )
  expect(JSON.parse(batch)).toEqual({
    input_file_id: file,
    endpoint: '/v1/responses',
    completion_window: '24h',
    output_expires_after: { anchor: 'created_at', seconds: ARTIFACT_SECONDS },
  })
})

test('output with corrupt, missing or repeated lines still returns the good item once', () => {
  const row = JSON.stringify({
    custom_id: 'item-1',
    response: {
      status_code: 200,
      body: {
        status: 'incomplete',
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'part' }] }],
      },
    },
  })

  expect(batchResults(`bad line\n${row}\n${row}\n`, 2)).toEqual([
    { index: 0, status: 'unavailable' },
    { index: 1, status: 'partial', text: 'part' },
  ])
})

test('submissions require explicit consent and reject excess bytes and custom tools', () => {
  const payload = {
    id: randomUUID(),
    kind: 'response',
    input: ['hello'],
    apiKey: key,
    maxCostMicros: MAX_COST_MICROS_PER_ITEM,
    acceptProviderRetention: true,
  }

  expect(submission.safeParse(payload).success).toBe(true)
  for (const overrides of [
    { acceptProviderRetention: false },
    { input: ['é'.repeat(MAX_INPUT_BYTES)] },
    { input: ['one', 'two'] },
    { tools: [] },
  ])
    expect(submission.safeParse({ ...payload, ...overrides }).success).toBe(false)
})
