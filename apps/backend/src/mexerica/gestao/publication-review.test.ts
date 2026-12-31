import { expect, test } from 'bun:test'

import { NOW, OWNER_TOKEN, setup, signedRequest } from './app-test-support'

const reference = { id: '507f1f77bcf86cd799439011', kind: 'page', confirmed: true }
const decide = (body: unknown, session?: string) =>
  signedRequest('/v1/publication-review/reject', {
    method: 'POST',
    session,
    body: JSON.stringify(body),
  })

test('publication review is invisible with the switch off, even to the reports operator', async () => {
  const { app } = setup({ moderationOperator: 'u-owner' })

  expect((await app.fetch(decide(reference, OWNER_TOKEN))).status).toBe(404)
  expect(
    await (await app.fetch(signedRequest('/v1/me', { session: OWNER_TOKEN }))).json(),
  ).toMatchObject({
    capabilities: [
      'self.read',
      'moderation.read',
      'moderation.decide',
      'stock.read',
      'stock.write',
    ],
  })
})

test('review needs the designated owner, a signed session and a valid refusal reason', async () => {
  const { app } = setup({
    moderationOperator: 'u-owner',
    publicationReview: true,
    sessions: {
      [OWNER_TOKEN]: { id: 'owner', userId: 'u-owner', passkeyAt: NOW },
      other: { id: 'other', userId: 'u-other', passkeyAt: NOW },
    },
    grants: {
      'u-owner': { id: 'op-owner', userId: 'u-owner', role: 'owner' },
      'u-other': { id: 'op-other', userId: 'u-other', role: 'owner' },
    },
  })

  expect((await app.fetch(decide(reference))).status).toBe(401)
  expect((await app.fetch(decide(reference, 'other'))).status).toBe(403)
  expect((await app.fetch(decide(reference, OWNER_TOKEN))).status).toBe(400)
  expect((await app.fetch(signedRequest('/v1/overview', { session: OWNER_TOKEN }))).status).toBe(
    404,
  )
  expect(
    await (await app.fetch(signedRequest('/v1/me', { session: OWNER_TOKEN }))).json(),
  ).toMatchObject({
    capabilities: [
      'self.read',
      'moderation.read',
      'moderation.decide',
      'publication_review.read',
      'publication_review.decide',
      'stock.read',
      'stock.write',
    ],
  })
})

test('ordinary management owners receive no review routes even with the switch on', async () => {
  const { app } = setup({ publicationReview: true })

  expect((await app.fetch(decide(reference, OWNER_TOKEN))).status).toBe(404)
})
