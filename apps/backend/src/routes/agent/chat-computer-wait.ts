import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { admitComputerWait } from '@/mexerica/computer-wait/admission'
import { requestedComputerWait } from '@/mexerica/computer-wait/rules'
import { fromSignedInApp } from '@/mexerica/owner-typed'
import { placeNewTask } from '@/mexerica/projects/conversation'

import { resolveChatConversation } from './chat-conversation'
import { acceptClientTail, validateChatBody } from './chat-validate'
import { resolveAgentCredentialAccess } from './credential-resolve'

import type { AgentChatBody } from './types'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

export async function admitComputerWaitRequest(
  c: Context<{ Variables: AuthVariables }>,
  body: AgentChatBody,
  teamId: string | undefined,
  locale: string,
): Promise<Response> {
  const intentId = requestedComputerWait(body.computerWait)

  if (!intentId)
    throw new AppError(400, 'invalid_request', 'A computer wait needs explicit consent')
  validateChatBody(body)
  if (
    !fromSignedInApp(c) ||
    body.messages.length !== 1 ||
    body.messages[0]?.role !== 'user' ||
    body.resume ||
    body.sendOnce ||
    body.resumeReason ||
    body.continueAfterInterruption ||
    body.decisionReplyTo
  )
    throw new AppError(
      409,
      'computer_wait_not_eligible',
      'This message cannot wait for its computer',
    )

  const userId = c.get('userId')
  const conversation = await resolveChatConversation(body, userId, teamId)
  const runOwnerUserId = conversation?.userId ?? userId
  const clientView = await acceptClientTail(
    body,
    body.id,
    runOwnerUserId,
    conversation,
    userId,
    undefined,
    undefined,
    teamId,
    true,
  )
  // A first message's choices are stored with the conversation it opens, as when it runs at once.
  const chosen =
    !conversation && body.credentialAccess !== undefined
      ? await resolveAgentCredentialAccess({ teamId, userId, selection: body.credentialAccess })
      : undefined
  const reply = await admitComputerWait(intentId, {
    ...(teamId ? { teamId } : {}),
    body,
    conversation,
    userId,
    runOwnerUserId,
    clientView,
    context: { locale, localTools: false, signedIn: true },
    streamId: body.streamId?.trim() || randomUUID(),
    readOnlyResume: false,
    credentialAccess: chosen?.access,
  })

  if (!conversation && teamId)
    await placeNewTask(body, { sessionId: body.id, teamId, userId, actor: userId })

  return Response.json(reply, { status: 202 })
}
