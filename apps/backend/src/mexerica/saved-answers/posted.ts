// In a Bot's private chat the turn's steps are not on screen, only its posts. So a post carries the
// kept answers its turn used, as the person would see them on the step itself.
import { isBotChat } from '@/lib/agent/db/archive'
import { agentConversations } from '@/lib/agent/db/shared'

import type { UsedAnswer } from './mark'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const FIELD = 'mexericaUsedAnswers'

type Pending = { turnKey: string; answers: UsedAnswer[] }
type Turn = Pick<PreviewToolContext, 'sessionId' | 'turnKey'>

/** Names stay out of the stored copy: the app reads them from the team, so none outlives its account. */
const nameless = ({ keptBy, editedBy, ...answer }: UsedAnswer): UsedAnswer => ({
  ...answer,
  keptBy: { userId: keptBy.userId },
  ...(editedBy ? { editedBy: { userId: editedBy.userId } } : {}),
})

/** Remembers the answer for this turn's next post; an earlier turn's are forgotten. */
export async function noteUsedAnswer({ sessionId, turnKey }: Turn, used: UsedAnswer) {
  const answer = nameless(used)
  const again = await agentConversations().updateOne(
    { sessionId, [`${FIELD}.turnKey`]: turnKey },
    { $push: { [`${FIELD}.answers`]: answer } },
  )

  if (!again.matchedCount)
    await agentConversations().updateOne(
      { sessionId },
      { $set: { [FIELD]: { turnKey, answers: [answer] } } },
    )
}

/** What this turn used since its last post, taken once, for the owner's own chat with the Bot. */
export async function takeUsedAnswers(
  { sessionId, turnKey }: Turn,
  channel: AgentConversation,
  bot: Pick<AgentConversation, 'userId'>,
): Promise<UsedAnswer[]> {
  if (!turnKey || !isBotChat(channel) || channel.external || channel.userId !== bot.userId)
    return []
  const before = (await agentConversations().findOneAndUpdate(
    { sessionId, [`${FIELD}.turnKey`]: turnKey },
    { $unset: { [FIELD]: '' } },
    { returnDocument: 'before', projection: { [FIELD]: 1 } },
  )) as { [FIELD]?: Pending } | null

  return before?.[FIELD]?.answers ?? []
}
