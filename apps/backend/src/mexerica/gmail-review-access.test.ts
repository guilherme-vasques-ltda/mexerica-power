import { describe, expect, test } from 'bun:test'

import { cliTokenDenied } from '@/lib/identity/cli-token-access'

// MEP-805: the owner's review of a Gmail message is read and decided from a sign-in only.
describe('Gmail review routes and tokens that act for a person', () => {
  const paths = [
    ['GET', '/agent/conversations/s1/gmail-reviews'],
    ['GET', '/agent/conversations/s1/gmail-reviews/r1'],
    ['POST', '/agent/conversations/s1/gmail-reviews/r1/decision'],
  ] as const

  test('every CLI token kind, agent runs and Bot tokens are refused', () => {
    for (const [method, path] of paths) {
      expect(cliTokenDenied({ kind: 'personal' }, method, path)).not.toBeNull()
      expect(cliTokenDenied({ kind: 'agent' }, method, path)).not.toBeNull()
      expect(cliTokenDenied({ kind: 'run' }, method, path)).not.toBeNull()
      expect(cliTokenDenied({ kind: 'personal', botSessionId: 'b1' }, method, path)).not.toBeNull()
    }
  })

  test('unrelated conversation routes keep their rules', () => {
    expect(
      cliTokenDenied({ kind: 'personal' }, 'GET', '/agent/conversations/s1/messages'),
    ).toBeNull()
    expect(
      cliTokenDenied({ kind: 'personal' }, 'POST', '/agent/conversations/s1/tool-approvals/t1'),
    ).toBeNull()
  })
})
