import assert from 'node:assert/strict'
import test from 'node:test'

import { sendOriginalPdf } from './original-pdf-wire.ts'

const key = 'fake-local-provider-key'
const signal = new AbortController().signal
const authorize = () => Promise.resolve()

test('Claude keeps only page citations for the approved document and never retries', async () => {
  let requests = 0
  const reply = await sendOriginalPdf({
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    key,
    signal,
    authorize,
    body: { max_tokens: 32 },
    transport: async (url, init) => {
      requests++
      assert.equal(url, 'https://api.anthropic.com/v1/messages')
      assert.equal(init?.redirect, 'manual')
      const citation = {
        type: 'page_location',
        document_index: 0,
        start_page_number: 2,
        end_page_number: 3,
      }

      return Response.json({
        model: 'claude-opus-5-5',
        stop_reason: 'end_turn',
        content: [
          {
            type: 'text',
            text: 'Answer',
            citations: [
              { ...citation, cited_text: 'Page two' },
              { ...citation, document_index: 1, cited_text: 'Other document' },
              { ...citation, end_page_number: 4, cited_text: 'Ambiguous excerpt' },
            ],
          },
        ],
      })
    },
  })

  assert.deepEqual(reply, {
    text: 'Answer',
    evidence: [{ attachment: 1, kind: 'pdf', page: 2, excerpt: 'Page two' }],
  })
  assert.equal(requests, 1)
})

test('Gemini requires a completed response from the exact model; page claims remain reported', async () => {
  const input = {
    provider: 'google' as const,
    model: 'gemini-helium',
    key,
    signal,
    authorize,
    body: {},
  }
  const candidate = {
    finishReason: 'STOP',
    content: { parts: [{ text: '“PDF quote” [1, p. 2]' }] },
  }

  assert.deepEqual(
    await sendOriginalPdf({
      ...input,
      transport: async () => Response.json({ modelVersion: input.model, candidates: [candidate] }),
    }),
    {
      text: '“PDF quote” [1, p. 2]',
      evidence: [{ attachment: 1, kind: 'pdf', page: 2, excerpt: 'PDF quote' }],
    },
  )
  await assert.rejects(
    sendOriginalPdf({
      ...input,
      transport: async () => Response.json({ modelVersion: 'other', candidates: [candidate] }),
    }),
    { code: 'unavailable' },
  )
})
