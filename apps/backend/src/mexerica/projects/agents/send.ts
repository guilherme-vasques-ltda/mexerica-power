// A message of the project's person that cites other Agents (MEP-2961). Each one cited answers
// once, in its own side conversation; nobody else is woken. The person's message there holds only
// what they typed: what the conversation said before travels apart, as content (see context.ts).
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { appendConversationMessages } from '@/lib/agent/db/transcript-autonomous'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { isDuplicateKey } from '@/mexerica/duplicate-key'
import { inSuspectTurn, markSuspectTurn } from '@/mexerica/outside-check/suspect-turn'

import { requireProject } from './access'
import { conversationSoFar } from './history'
import { callableAgent, isProjectMember } from './members'
import { settleCited } from './settle'
import { citedMessageId, projectCited, setupCitedIndexes } from './store'
import { openVisit } from './visit'

import type { Scope } from './members'
import type { CitedDoc } from './store'

export type CitedSend = {
  messageId: string
  text: string
  agentIds: string[]
  /** The project's own Agent is cited too: the app sends the message to it as usual. */
  alsoBot: boolean
  locale?: string
}

async function keepPersonsMessage(scope: Scope, botId: string, send: CitedSend) {
  const metadata = await createMessageMetadata(scope.userId, 'nuphos')

  await appendConversationMessages({
    sessionId: botId,
    userId: scope.userId,
    teamId: scope.teamId,
    messages: [
      {
        id: send.messageId,
        role: 'user',
        parts: [{ type: 'text', text: send.text }],
        metadata: {
          ...metadata,
          botMentions: send.agentIds.map((id) => ({ id, mode: 'wake' as const })),
        },
      },
    ],
  })
}

export async function sendToCited(scope: Scope, send: CitedSend) {
  const { project, bot } = await requireProject(scope)
  const { teamId, userId, projectId } = scope
  const agents = await Promise.all(
    [...new Set(send.agentIds)].map(async (id) => {
      const found = (await isProjectMember(scope, id)) ? await callableAgent(id, scope) : null

      if (!found)
        throw new AppError(409, 'project_agent_unavailable', 'This Agent cannot answer here now')

      return found
    }),
  )

  await setupCitedIndexes()
  const history = await conversationSoFar(bot.sessionId, userId, send.messageId)

  if (!send.alsoBot) await keepPersonsMessage(scope, bot.sessionId, send)
  await Promise.all(
    agents.map(async (agent) => {
      const _id = `${projectId}:${send.messageId}:${agent.sessionId}`

      if (await projectCited().findOne({ _id }, { projection: { _id: 1 } })) return
      const now = new Date()
      const doc: CitedDoc = {
        _id,
        teamId,
        userId,
        projectId,
        messageId: send.messageId,
        agentId: agent.sessionId,
        botId: bot.sessionId,
        visitId: '',
        state: 'running',
        history,
        alsoBot: send.alsoBot,
        createdAt: now,
        updatedAt: now,
      }

      try {
        await projectCited().insertOne(doc)
      } catch (error) {
        if (isDuplicateKey(error)) return
        throw error
      }
      await startVisit(doc, agent, send, project.name).catch(async (error: unknown) => {
        logError('mexerica.projects.cited_start_failed', error, { session_id: agent.sessionId })
        await projectCited().updateOne(
          { _id, state: 'running' },
          { $set: { state: 'failed', history: '', updatedAt: new Date() } },
        )
      })
    }),
  )
}

async function startVisit(
  doc: CitedDoc,
  agent: NonNullable<Awaited<ReturnType<typeof callableAgent>>>,
  send: CitedSend,
  title: string,
) {
  const { teamId, userId, botId, messageId } = doc
  const visit = await openVisit(doc, agent, title, send.locale)

  await projectCited().updateOne({ _id: doc._id }, { $set: { visitId: visit.sessionId } })
  // A conversation held for something it read stays held where it is answered.
  if (await inSuspectTurn(botId)) await markSuspectTurn(visit.sessionId)
  if (await agentMessages().findOne({ sessionId: visit.sessionId, userId, messageId }))
    throw new Error('The message was already delivered')
  await agentConversations().updateOne(
    { sessionId: visit.sessionId, teamId, userId },
    { $set: { lastActiveAt: new Date() } },
  )
  const metadata = await createMessageMetadata(userId, 'nuphos')
  const { startConversationTurn } = await import('@/lib/agent/conversation-turn')
  const { run } = await startConversationTurn(
    {
      userId,
      teamId,
      targetSessionId: visit.sessionId,
      messageId: citedMessageId(messageId),
      locale: send.locale ?? visit.metadata?.locale ?? 'en-US',
      ownTurn: true,
    },
    visit,
    send.text,
    'agent.resource',
    metadata,
  )

  run
    .catch((error: unknown) => {
      logError('mexerica.projects.cited_turn_failed', error, { session_id: visit.sessionId })
    })
    .finally(() => {
      settleCited(visit.sessionId, { mayFail: true }).catch((error: unknown) => {
        logError('mexerica.projects.cited_settle_failed', error, { session_id: visit.sessionId })
      })
    })
}
