import { getConversationBySessionId } from '@/lib/agent/db'
import { answeringTeammate } from '@/lib/claude-code-preview/preview-tools/channel-members'
import { AppError } from '@/lib/errors'

import type { AuthVariables } from '@/middleware/auth'
import type { ConversationTeamAuthVariables } from '@/routes/teams/conversation-auth'
import type { Context } from 'hono'

const REFUSAL =
  'This turn answers a chat your owner is not in, so you cannot do this for them. ' +
  'Ask your owner to do it.'

/**
 * Why a conversation's turn may not open its person's Bot to others, or null when it may: the rule
 * `channel_invite` follows, for the other ways a turn can do it. A conversation gone is refused.
 */
export async function ownersWordMissing(turn: {
  sessionId: string
  teamId: string
}): Promise<string | null> {
  const self = await getConversationBySessionId(turn.sessionId)

  return !self || (await answeringTeammate(turn, self)) ? REFUSAL : null
}

/** The same rule on a route a turn may call: a person calling it themselves always passes. */
export async function assertOwnersWordOnTurn(
  c: Context<{ Variables: AuthVariables }>,
  teamId: string,
): Promise<void> {
  const turn = (c as Context<{ Variables: ConversationTeamAuthVariables }>).get('conversationAgent')
  const refused = turn && (await ownersWordMissing({ sessionId: turn.sessionId, teamId }))

  if (refused) throw new AppError(403, 'owners_word_required', refused)
}
