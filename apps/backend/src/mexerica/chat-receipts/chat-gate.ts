import { createHmac } from 'node:crypto'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { isOpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { leavingAmong } from '../composio-team-connections'
import { fromSignedInApp } from '../owner-typed'

import { replayChatReceipt, validReceiptId } from './acceptance'
import { reloadReceiptedIntent } from './transcript'

import type { AuthVariables } from '@/middleware/auth'
import type { AgentChatBody } from '@/routes/agent/types'
import type { Context } from 'hono'

const unavailable = () =>
  new AppError(
    409,
    'message_receipts_unavailable',
    'This request cannot be confirmed on this server.',
  )

export function receiptKey() {
  const secret = config.auth.jwtSecret

  if (!secret) throw unavailable()

  return {
    key: createHmac('sha256', secret).update('mep725/v1/intent-key').digest(),
    version: createHmac('sha256', secret)
      .update('mep725/v1/key-version')
      .digest('hex')
      .slice(0, 16),
  }
}

export async function appReceiptReplay(
  c: Context<{ Variables: AuthVariables }>,
  body: AgentChatBody,
  teamId: string | undefined,
) {
  if (!('clientMessageId' in body)) return null
  if (
    !fromSignedInApp(c) ||
    !teamId ||
    !validReceiptId(body.clientMessageId) ||
    !validReceiptId(body.id)
  )
    throw unavailable()
  const userId = c.get('userId')
  const conversation = await getConversationBySessionId(body.id)

  if (
    !conversation ||
    conversation.userId !== userId ||
    conversation.teamId !== teamId ||
    !(await getTeamMembership(userId, teamId)) ||
    (await leavingAmong([userId])).size
  )
    throw unavailable()
  const message = body.messages[0]
  const list = Array.isArray(message?.parts) ? message.parts : []
  const part = list[0]
  const runtime = body.agentRuntime ?? conversation.agentRuntime

  if (
    body.messages.length !== 1 ||
    message?.role !== 'user' ||
    list.length !== 1 ||
    part?.type !== 'text' ||
    typeof part.text !== 'string' ||
    part.text.length > 16_000 ||
    !isOpenAbProvider(runtime) ||
    body.resume ||
    body.resumeReason ||
    body.continueAfterInterruption ||
    body.decisionReplyTo ||
    body.credentialAccess ||
    body.workspace ||
    body.mexericaProjectId ||
    body.mexericaProjectGroupId ||
    (body.initialSessionConfig &&
      Object.keys(body.initialSessionConfig).some((key) => key !== 'model'))
  )
    throw unavailable()
  const scope = {
    teamId,
    ownerUserId: userId,
    actorUserId: userId,
    sessionId: body.id,
    clientMessageId: body.clientMessageId,
  }
  const receipt = await replayChatReceipt({
    scope,
    key: receiptKey(),
    intent: {
      text: part.text,
      attachments: [],
      runtime,
      ...(body.runtimeId ? { runtimeId: body.runtimeId } : {}),
      model: body.initialSessionConfig?.model ?? '',
      mode: body.permissionMode ?? 'auto',
    },
    reload: (id) => reloadReceiptedIntent(scope, id),
  })

  if (!receipt) throw unavailable()

  return c.json({ messageReceipt: receipt })
}
