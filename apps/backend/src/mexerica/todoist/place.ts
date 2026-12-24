// Where a Bot's turn is answered. Todoist is the person's own, so nobody else may ask for it or read
// the answer: a channel, a group, Slack, a webhook or another agent never reaches it.
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { memoryAudience } from '@/lib/claude-code-preview/preview-tools/memory-audience'

import { runInOwnerBotChat } from '../computer-access/command-approval'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** `chat`: the person wrote and is there to answer. `schedule`: their own automation. */
export type TurnPlace = 'chat' | 'schedule' | null

export async function turnPlace(ctx: PreviewToolContext): Promise<TurnPlace> {
  if (ctx.bergaRole === 'leader') return null
  const audience = await memoryAudience(ctx)

  if (audience === 'private') {
    if (ctx.turnOrigin === 'user') return ctx.turnHuman === true ? 'chat' : 'schedule'
    // The person's post in their chat with the Bot wakes it as a trigger, and so does a schedule's.
    const chat = await runInOwnerBotChat(ctx.sessionId, ctx.userId)

    return chat && chat.schedule === undefined ? 'chat' : 'schedule'
  }
  if (audience !== 'team' || ctx.turnOrigin !== 'trigger') return null
  // A schedule in the Bot's own conversation answers no channel; a turn woken by one always does.
  const run = await activeRunForSession(ctx.userId, ctx.sessionId)
  const channels = run && (await liveChannels(ctx.userId, run))

  return channels?.length === 0 ? 'schedule' : null
}
