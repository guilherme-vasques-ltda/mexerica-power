// Where a Bot's turn is answered. Todoist is the person's own, so nobody else may ask for it or read
// the answer. Each place allowed here is proved by what the server recorded; anything else is refused.
import { conversationParticipantIds } from '@/lib/agent/db/participants'
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { getConversationBySessionId } from '@/lib/agent/db'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { memoryAudience } from '@/lib/claude-code-preview/preview-tools/memory-audience'

import { askedByOwner } from '../chrome-extension/asker'
import { runInOwnerBotChat } from '../computer-access/command-approval'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** `chat`: the person wrote and is there to answer. `schedule`: their own automation. */
export type TurnPlace = 'chat' | 'schedule' | null

/** Whether nobody else reads this conversation; a Bot's own is only its owner's. */
async function readByOwnerAlone(sessionId: string) {
  const conversation = await getConversationBySessionId(sessionId)

  if (!conversation) return false

  return (
    isBot(conversation) ||
    (generalAccessOf(conversation) === 'none' &&
      conversationParticipantIds(conversation).length === 1)
  )
}

export async function turnPlace(ctx: PreviewToolContext): Promise<TurnPlace> {
  if (ctx.bergaRole === 'leader') return null
  const audience = await memoryAudience(ctx)

  if (audience !== 'private' && audience !== 'team') return null
  if (!(await askedByOwner(ctx))) return null
  if (audience === 'private') {
    if (ctx.turnOrigin === 'user') return ctx.turnHuman === true ? 'chat' : null
    // The person's post in their chat with the Bot wakes it as a trigger, and so does a schedule's.
    const chat = await runInOwnerBotChat(ctx.sessionId, ctx.userId)

    if (!chat) return null

    return chat.schedule === undefined ? 'chat' : 'schedule'
  }
  if (ctx.turnOrigin !== 'trigger' || !(await readByOwnerAlone(ctx.sessionId))) return null
  // A schedule in the conversation itself answers no channel; a turn woken by one always does.
  const run = await activeRunForSession(ctx.userId, ctx.sessionId)
  const channels = run && (await liveChannels(ctx.userId, run))

  return channels?.length === 0 ? 'schedule' : null
}
