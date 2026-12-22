// A Bot changing its own face when asked: the settings card is skipped when it can be undone.
import { setConversationAvatar } from '@/lib/agent/db'
import { isMexeriquinha } from '@/lib/agent/mexeriquinhas'

import { isBergaSession } from '../berga/marker'

import { actorOf, mayActAlone } from './policy'
import { recorded } from './store'

import type { ResolvedSetting } from '../chat-settings/catalog'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** What was changed, or null when the person decides it in the card. */
export async function changeFaceAlone(
  ctx: PreviewToolContext,
  current: ResolvedSetting,
  next: { value: string; display: string },
  may = mayActAlone,
) {
  const { botId, value: before, display: from, targetName: title } = current

  // A photo is deleted once replaced, so only a face from the catalog can come back.
  if (!isMexeriquinha(before) || (await isBergaSession(botId))) return null
  if (!(await may(ctx, 'bot_face'))) return null
  const changes = [{ field: 'face', from, to: next.display }]
  const { actionId } = await recorded(
    await actorOf(ctx),
    {
      kind: 'bot_face',
      alone: true,
      strict: true,
      title,
      changes,
      target: botId,
      before,
      after: next.value,
    },
    async () => {
      if (!(await setConversationAvatar(botId, next.value, ctx.userId, undefined, before)))
        throw new Error('The face changed meanwhile.')

      return null
    },
  )

  return {
    changed: true,
    setting: 'bot.avatar',
    target: title,
    before: from,
    after: next.display,
    ...(actionId
      ? { acted: { id: actionId, teamId: ctx.teamId, kind: 'bot_face', title, changes } }
      : {}),
    next: 'Done, with no card needed. Tell the person in one short line what changed and that they can undo it in the chat.',
  }
}
