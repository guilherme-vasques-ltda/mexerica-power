import { isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { sameBoundary } from '@/mexerica/reserved-bots/boundary'

import { proposals } from './proposal-store'

import type { Receipt, Scope } from './proposal-store'

export async function target(scope: Scope & { sessionId: string }, sessionId: string) {
  const row = await agentConversations().findOne({
    sessionId,
    userId: scope.userId,
    teamId: scope.teamId,
    archivedAt: { $exists: false },
    external: { $exists: false },
  })

  if (
    !row ||
    !isBot(row) ||
    row.parentSessionId ||
    !(await sameBoundary(scope.sessionId, row.sessionId))
  ) {
    throw new AppError(409, 'berga_bot_unavailable', 'Choose one of your available bots.')
  }

  return row.title
}

// Switching editors is neither approval nor rejection of an automated consultation.
// Grant the local composer to just one window. No draft text enters this request.
export async function claimDraft(scope: Scope, id: string): Promise<Receipt> {
  const key = {
    ...scope,
    _id: id,
    'action.kind': 'handoff',
    decision: { $exists: false },
    result: { $exists: false },
  }
  const row = await proposals().findOne({ ...key, expiresAt: { $gt: new Date() } })

  if (
    !row ||
    row.action.kind !== 'handoff' ||
    (await target({ ...scope, sessionId: row.originSessionId }, row.action.botId)) !== row.name
  )
    throw new AppError(409, 'berga_bot_changed', 'The bot changed. Ask for a new proposal.')

  const claimed = await proposals().updateOne(
    { ...key, expiresAt: { $gt: new Date() }, createdAt: row.createdAt },
    { $set: { decision: 'draft', result: {} } },
  )

  if (!claimed.modifiedCount)
    throw new AppError(409, 'berga_proposal_answered', 'This proposal already has an answer.')

  return {}
}
