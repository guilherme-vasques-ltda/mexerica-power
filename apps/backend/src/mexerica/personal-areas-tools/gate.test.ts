import { expect, test } from 'bun:test'

import { ownerTurn } from './gate'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx = {
  teamId: 'team',
  userId: 'owner',
  sessionId: 'chat',
  turnKey: 'turn',
  turnOrigin: 'user',
  locale: 'pt-BR',
} as PreviewToolContext

test('a turn the person did not positively send never reaches their areas', async () => {
  for (const change of [
    {},
    { turnHuman: false },
    { turnHuman: true, turnKey: undefined },
    { turnHuman: true, turnOrigin: 'trigger' },
    { turnHuman: true, callerTurnKey: 'earlier' },
    { turnHuman: true, slackThread: { channel: 'c', threadTs: '1' } },
    { turnHuman: true, conversationOwnerUserId: 'other' },
  ])
    expect(await ownerTurn({ ...ctx, ...change } as PreviewToolContext)).toBe(false)
})
