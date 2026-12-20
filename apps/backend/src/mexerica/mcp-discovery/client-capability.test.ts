import { expect, test } from 'bun:test'

import { config } from '@/config'

import { catalogSignIn } from './client-capability'

test('only an authenticated app sign-in can negotiate V1, and only on the local stack', () => {
  const original = config.localStack
  const app = { sessionId: 'fixture-sign-in' }

  try {
    config.localStack = false
    expect(catalogSignIn(app, true)).toBeUndefined()
    config.localStack = true
    expect(catalogSignIn(app, false)).toBeUndefined()
    expect(catalogSignIn({}, true)).toBeUndefined()
    expect(catalogSignIn({ ...app, agentRun: true }, true)).toBeUndefined()
    expect(
      catalogSignIn({ ...app, previewConversationOwnerUserId: 'fixture-bot' }, true),
    ).toBeUndefined()
    expect(catalogSignIn(app, true)).toBe(app.sessionId)
  } finally {
    config.localStack = original
  }
})
