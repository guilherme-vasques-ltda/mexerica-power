// A cited Agent's turn ended (MEP-2961): its last words are copied into the project's
// conversation under its name. The copy is a stored message and nothing more: it wakes nobody.
import { appendConversationMessages } from '@/lib/agent/db/transcript-autonomous'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { logEvent } from '@/lib/observability'
import { inSuspectTurn, markSuspectTurn } from '@/mexerica/outside-check/suspect-turn'

import { privateProject } from './access'
import { callableAgent, isProjectMember } from './members'
import { citedMessageId, projectCited } from './store'

import type { CitedDoc } from './store'

/** How long a message may be neither waiting, running nor answered before it is given up. */
const LOST_MS = 60_000

const textOf = (parts: unknown) =>
  (Array.isArray(parts) ? (parts as { type?: unknown; text?: unknown }[]) : [])
    .flatMap((part) => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : []))
    .join('\n')
    .trim()

/** What the Agent answered to one message, or undefined while there is nothing to copy. */
async function answerTo(doc: CitedDoc) {
  const scope = { sessionId: doc.visitId, userId: doc.userId }
  const asked = await agentMessages().findOne(
    { ...scope, messageId: citedMessageId(doc.messageId) },
    { projection: { index: 1 } },
  )

  if (!asked) return { delivered: false as const }
  const after = await agentMessages()
    .find({ ...scope, index: { $gt: asked.index } }, { projection: { role: 1, parts: 1 } })
    .sort({ index: 1 })
    .limit(50)
    .toArray()
  const next = after.findIndex((message) => message.role === 'user')
  const said = (next < 0 ? after : after.slice(0, next))
    .filter((message) => message.role === 'assistant')
    .map((message) => textOf(message.parts))
    .filter(Boolean)
    .at(-1)

  return { delivered: true as const, said, superseded: next >= 0 }
}

async function finish(id: string, state: CitedDoc['state']) {
  await projectCited().updateOne(
    { _id: id, state: { $in: ['running', 'copying'] } },
    // What it was shown of the conversation is not kept once it is over.
    { $set: { state, history: '', updatedAt: new Date() } },
  )
}

class Gone extends Error {}

async function copy(doc: CitedDoc, said: string) {
  const { teamId, userId, projectId, agentId, botId, visitId } = doc
  const scope = { userId, teamId, projectId }
  const agent = await callableAgent(agentId, scope)

  if (!agent || !(await isProjectMember(scope, agentId))) return finish(doc._id, 'failed')
  if (await inSuspectTurn(visitId)) {
    // Kept with the citation: the mark may be lifted before the project's Agent reads the reply.
    await projectCited().updateOne({ _id: doc._id }, { $set: { held: true } })
    await markSuspectTurn(botId)
  }
  try {
    const kept = await appendConversationMessages({
      sessionId: botId,
      userId,
      teamId,
      messages: [
        {
          id: `reply-${doc.messageId}-${agentId}`,
          role: 'user',
          parts: [{ type: 'text', text: said }],
          metadata: {
            version: 1,
            sender: {
              type: 'agent',
              id: agentId,
              displayName: agent.title || 'Agent',
              ...(agent.agentRuntime ? { agentRuntime: agent.agentRuntime } : {}),
            },
            source: 'agent.thread',
            sourceSessionId: visitId,
            sentAt: new Date().toISOString(),
            projectCited: true,
          },
        },
      ],
      requireConversation: { projectBotOf: projectId },
      // Asked once more inside the write that keeps the reply.
      beforeAppend: async () => {
        if (!(await privateProject(scope)) || !(await isProjectMember(scope, agentId)))
          throw new Gone()
      },
    })

    await finish(doc._id, kept ? 'done' : 'failed')
  } catch (error) {
    if (!(error instanceof Gone)) throw error
    await finish(doc._id, 'failed')
  }
}

async function settle(doc: CitedDoc, mayFail: boolean) {
  const conversation = await agentConversations().findOne(
    { sessionId: doc.visitId, userId: doc.userId },
    { projection: { 'claudeCodePreviewContext.activeTurnKey': 1 } },
  )
  const answer = await answerTo(doc)
  const working = conversation?.claudeCodePreviewContext?.activeTurnKey

  if (answer.delivered && answer.said && (!working || answer.superseded))
    return copy(doc, answer.said)
  if (!mayFail || working || (await activeRunForSession(doc.userId, doc.visitId))) return
  const waiting = await listPendingUserMessages(doc.userId, doc.visitId)

  if (waiting.some((message) => message.id === citedMessageId(doc.messageId))) return
  if (!answer.delivered && Date.now() - doc.createdAt.getTime() < LOST_MS) return
  logEvent('warn', 'mexerica.projects.cited_unanswered', { session_id: doc.visitId })
  await finish(doc._id, 'failed')
}

/** `mayFail` once the turn's own run is over: before that, a missing answer may still come. */
export async function settleCited(visitId: string, { mayFail = false } = {}) {
  const waiting = await projectCited().find({ visitId, state: 'running' }).toArray()

  for (const doc of waiting) await settle(doc, mayFail)
}
