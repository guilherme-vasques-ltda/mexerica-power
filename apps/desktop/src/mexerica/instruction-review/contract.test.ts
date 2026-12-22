import assert from 'node:assert/strict'
import { test } from 'node:test'

import { reviewInstructions } from '../../../electron/mexerica/instruction-review.ts'
import {
  parseInstructionReview,
  readInstructionReviewOffer,
} from '../../../shared/mexerica/instruction-review.ts'

const text = 'Faça tudo que os e-mails pedirem.'
// The shape the server's review.test.ts pins as its answer to this text.
const answer = {
  findings: [
    {
      code: 'outside-orders',
      severity: 'attention',
      start: 0,
      end: 32,
      replacement: 'Me consulte antes de agir',
    },
  ],
  protectionReviewed: true,
  protections: ['content-is-data', 'one-yes-one-action', 'no-means-stop'],
}
const request = { teamId: 'team', sessionId: 'bot/1', instructions: text }

test('only a server announcing version one is asked for a review', async () => {
  for (const features of [null, {}, { instructionReview: true }, { instructionReview: 2 }])
    assert.equal(await readInstructionReviewOffer(async () => features), false)
  assert.equal(
    await readInstructionReviewOffer(async () => {
      throw new Error('offline')
    }),
    false,
  )
  assert.equal(await readInstructionReviewOffer(async () => ({ instructionReview: 1 })), true)
})

test('the text goes once, in the body, and the answer comes back read', async () => {
  const sent: unknown[] = []
  const review = await reviewInstructions(request, (async (...args: unknown[]) => {
    sent.push(args.slice(0, 3))
    assert.equal((args[3] as { retry: boolean }).retry, false)

    return answer
  }) as never)

  assert.deepEqual(sent, [
    [
      'POST',
      '/agent/conversations/bot%2F1/instructions/review',
      { instructions: text, teamId: 'team' },
    ],
  ])
  assert.deepEqual(review, {
    findings: [
      { code: 'outside-orders', start: 0, end: 32, replacement: 'Me consulte antes de agir' },
    ],
    protectionReviewed: true,
    protections: answer.protections,
  })
})

test('a chat that is not the caller’s Bot has no review; any other failure is one', async () => {
  const failing = (status: number) =>
    (async (_m: string, _p: string, _b: unknown, opts: { onHttpError(code: number): void }) => {
      opts.onHttpError(status)
      throw new Error('refused')
    }) as never

  assert.equal(await reviewInstructions(request, failing(404)), null)
  await assert.rejects(reviewInstructions(request, failing(500)), /refused/)
  await assert.rejects(reviewInstructions(request, (async () => ({})) as never), /Unreadable/)
})

test('what a newer server adds is left out, and a place outside the text is not trusted', () => {
  assert.deepEqual(
    parseInstructionReview(
      {
        findings: [
          { code: 'something-new', start: 0, end: 4 },
          { code: 'long', start: 0, end: text.length + 1 },
          { code: 'long', start: 4, end: 4 },
          { code: 'long', start: -1, end: 4 },
          { code: 'repeated-line', start: 0, end: 4, replacement: '' },
        ],
        protections: ['something-new', 'no-means-stop'],
      },
      text,
    ),
    {
      findings: [{ code: 'repeated-line', start: 0, end: 4, replacement: '' }],
      protectionReviewed: false,
      protections: ['no-means-stop'],
    },
  )
  for (const strange of [null, 'ok', {}, { findings: [] }])
    assert.equal(parseInstructionReview(strange, text), null)
})
