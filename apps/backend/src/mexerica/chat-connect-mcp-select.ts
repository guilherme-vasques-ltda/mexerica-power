import { closeInputRequestRecord } from '@/lib/agent/db/closed-input-requests'
import { recordAgentEvent } from '@/lib/agent/db/events'
import { agentConversations, withTeamScope } from '@/lib/agent/db/shared'
import { withTransaction } from '@/lib/db'
import { logError } from '@/lib/observability'
import { reconcileSlackDecisionCards } from '@/mexerica/slack-decision-reconcile'
import { runSerializedForRequest } from '@/mexerica/slack-decision-sync'

import type { PendingAnswer } from './chat-connect-publisher'
import type { ClosedInputRequest } from '@/lib/agent/db/closed-input-requests'
import type { WaitingAnswer } from '@/lib/agent/waiting-answers'
import type { ClientSession } from 'mongodb'

/**
 * Closes a Mexerica Plugins card and, for a team MCP server, adds it to the selection of each Bot
 * the person enabled it for, in one transaction: the card closes only while it is still open, and
 * the selection and the answer left for its bot are written only with it. Null when the card was
 * no longer open: nothing is written. Returns the Bots whose selection now has the server; one gone
 * meanwhile is left out.
 */
export async function concludeChatConnect(args: {
  sessionId: string
  requestId: string
  serverId: string | null
  botIds: string[]
  userId: string
  teamId: string
  pending: (selected: string[]) => PendingAnswer
  bindDevice?: (session: ClientSession) => Promise<void>
}): Promise<string[] | null> {
  const state: { selected: string[] | null; closed: ClosedInputRequest | null } = {
    selected: null,
    closed: null,
  }
  const now = new Date()

  await runSerializedForRequest(args.sessionId, args.requestId, async (lease) => {
    await withTransaction(async (session) => {
      state.selected = null
      state.closed = null
      await lease.assertOwnedInSession(session)
      const closed = await closeInputRequestRecord(
        {
          sessionId: args.sessionId,
          userId: args.userId,
          teamId: args.teamId,
          inputRequests: { $elemMatch: { id: args.requestId, status: 'open' } },
        },
        args.requestId,
        'answered',
        session,
        undefined,
        { resolution: { source: 'mexerica', kind: 'answered' } },
      )

      if (!closed) return
      state.closed = closed
      const done: string[] = []

      for (const botId of args.serverId === null ? [] : args.botIds) {
        // Alone, so a concurrent edit to the rest of the selection survives.
        const updated = await agentConversations().findOneAndUpdate(
          withTeamScope({ sessionId: botId, userId: args.userId }, args.teamId),
          {
            $addToSet: { 'credentialAccess.mcpServerIds': args.serverId },
            $set: {
              'credentialAccess.updatedAt': now,
              'credentialAccess.updatedBy': args.userId,
              lastActiveAt: now,
            },
          },
          { returnDocument: 'after', session },
        )

        if (updated) done.push(botId)
      }
      if (args.bindDevice) {
        if (done.length !== 1 || done[0] !== args.sessionId)
          throw new Error('MCP selection changed')
        await args.bindDevice(session)
      }
      const entry: WaitingAnswer = {
        requestId: args.requestId,
        cause: 'offline',
        at: now,
        message: args.pending(done),
      }

      await agentConversations().updateOne(
        { sessionId: args.sessionId, userId: args.userId, teamId: args.teamId },
        { $push: { waitingAnswers: entry } },
        { session },
      )
      state.selected = done
    })
  })
  if (state.closed?.slackMessages?.length) {
    void reconcileSlackDecisionCards(
      {
        id: args.requestId,
        sessionId: args.sessionId,
        ownerUserId: args.userId,
        teamId: args.teamId,
        question: state.closed.question,
        slackMessages: state.closed.slackMessages,
        sensitive: state.closed.resolution?.sensitive,
      },
      state.closed.resolution ?? { source: 'mexerica', kind: 'answered' },
    ).catch((error: unknown) => {
      logError('agent.decision.slack_reconcile_failed', error, {
        session_id: args.sessionId,
        request_id: args.requestId,
      })
    })
  }
  if (args.serverId !== null) {
    for (const botId of state.selected ?? [])
      recordAgentEvent({
        conversationId: botId,
        event: 'credentials.updated',
        userId: args.userId,
        data: { mcpServerIds: [args.serverId] },
      })
  }

  return state.selected
}

export async function mcpServerSelectedForBot(args: {
  botId: string
  serverId: string
  userId: string
  teamId: string
}): Promise<boolean> {
  const found = await agentConversations().findOne(
    withTeamScope(
      {
        sessionId: args.botId,
        userId: args.userId,
        'credentialAccess.mcpServerIds': args.serverId,
      },
      args.teamId,
    ),
    { projection: { _id: 1 } },
  )

  return found !== null
}
