import { expect, test } from 'bun:test'

import { conversationConsent, listingResource, proposal } from './rotas-oauth-fixture'

test('consent names the conversation and grants pull and reply independently', () => {
  const issuer = conversationConsent()
  const pull = issuer.request(proposal)
  const reply = issuer.request({ ...proposal, scopes: ['conversation:reply'] })
  const refused = issuer.request(proposal)
  const otherAudience = issuer.request({ ...proposal, audience: listingResource })
  const changed = { ...proposal, scopes: [...proposal.scopes] }
  const snapshot = issuer.request(changed)

  changed.scopes.push('conversation:reply')
  expect(issuer.decide(pull, 'another-owner', true)).toBeUndefined()
  expect(issuer.decide(refused, 'owner', false)).toBeUndefined()
  expect(issuer.decide(refused, 'owner', true)).toBeUndefined()
  expect(issuer.decide(otherAudience, 'owner', true)).toBeUndefined()
  const readKey = issuer.decide(pull, 'owner', true)!
  const replyKey = issuer.decide(reply, 'owner', true)!
  const frozenKey = issuer.decide(snapshot, 'owner', true)!

  expect(issuer.decide(pull, 'owner', true)).toBeUndefined()
  expect(issuer.allows(readKey, proposal, 'conversation:pull', 9_999)).toBe(true)
  expect(issuer.allows(readKey, proposal, 'conversation:reply', 9_999)).toBe(false)
  expect(issuer.allows(replyKey, proposal, 'conversation:reply', 9_999)).toBe(true)
  expect(issuer.allows(replyKey, proposal, 'conversation:pull', 9_999)).toBe(false)
  expect(issuer.allows(frozenKey, proposal, 'conversation:reply', 9_999)).toBe(false)
  for (const mismatch of [
    { audience: listingResource },
    { teamId: 'another-team' },
    { ownerId: 'another-owner' },
    { linkId: 'another-link' },
    { epoch: 'rotated-authorization' },
  ])
    expect(issuer.allows(readKey, { ...proposal, ...mismatch }, 'conversation:pull', 1)).toBe(false)
  expect(issuer.allows(replyKey, proposal, 'conversation:reply', 10_000)).toBe(false)
  issuer.revoke(replyKey)
  expect(issuer.allows(replyKey, proposal, 'conversation:reply', 9_999)).toBe(false)
  expect(issuer.allows(readKey, proposal, 'conversation:pull', 9_999)).toBe(true)
})
