// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentMessages } from '@/lib/agent/db/shared'

import { id } from '../../../../../packages/skyberga/src/schema.ts'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type Owner = Pick<PreviewToolContext, 'userId' | 'sessionId' | 'teamId'>
type Chat = Pick<AgentConversation, keyof Owner | 'archivedAt' | 'claudeCodePreviewContext'>

const owns = (ctx: Owner, chat: Chat) =>
  ctx.userId === chat.userId &&
  ctx.sessionId === chat.sessionId &&
  ctx.teamId === chat.teamId &&
  !chat.archivedAt

export function resultMessage(ctx: PreviewToolContext, chat: Chat) {
  const turn = chat.claudeCodePreviewContext

  if (
    owns(ctx, chat) &&
    (!ctx.conversationOwnerUserId || ctx.conversationOwnerUserId === ctx.userId) &&
    ctx.turnHuman &&
    ctx.turnOrigin === 'user' &&
    ctx.callerTurnOrigin === 'user' &&
    ctx.turnKey &&
    ctx.callerTurnKey === ctx.turnKey &&
    turn?.activeTurnKey === ctx.turnKey &&
    turn.activeTurnOrigin === 'user' &&
    turn.activeTurnHuman &&
    id(turn.ownerRequestId)
  )
    return turn.ownerRequestId
}

async function stored({ userId, sessionId }: Owner, messageId: string) {
  return Boolean(
    await agentMessages().findOne(
      { userId, sessionId, messageId, role: 'user' },
      { projection: { _id: 1 } },
    ),
  )
}

export async function mayShowResult(ctx: Owner, chat: Chat, messageId: unknown, exists = stored) {
  if (!owns(ctx, chat) || !id(messageId)) return false
  const turn = chat.claudeCodePreviewContext

  return (
    (turn?.activeTurnHuman === true &&
      turn.activeTurnOrigin === 'user' &&
      Boolean(turn.activeTurnKey) &&
      turn.ownerRequestId === messageId) ||
    (await exists(ctx, messageId))
  )
}
