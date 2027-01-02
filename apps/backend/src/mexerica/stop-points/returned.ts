// The result of delegated work starts a turn of its own in the conversation that asked for it. That
// turn goes on with what was asked, so it is under the same stop points: those kept with the job or
// with Berga's request, never what a message says.
import { agentConversations } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'

import { bergaRequests } from '../berga/dispatch-store'

type Turn = { sessionId: string; teamId: string }

/** The points of the jobs this conversation opened, and of the requests it made, that these messages bring back. */
export async function returnedStopPoints(
  { sessionId, teamId }: Turn,
  inputs: readonly { metadata?: unknown }[],
): Promise<string[]> {
  const messages = inputs.flatMap(({ metadata }) => parseMessageMetadata(metadata) ?? [])
  const jobs = messages.flatMap(({ source, sourceSessionId }) =>
    source === 'agent.thread' && sourceSessionId ? [sourceSessionId] : [],
  )
  // Berga's messages say which request they are about by where and when it was asked.
  const asked = messages.flatMap(({ source, sender, askedFrom }) =>
    source === 'agent.resource' && sender.id === 'berga' && askedFrom?.sessionId === sessionId
      ? [new Date(askedFrom.at)]
      : [],
  )
  const [opened, requests] = await Promise.all([
    jobs.length
      ? agentConversations()
          .find(
            { sessionId: { $in: jobs }, teamId, parentSessionId: sessionId },
            { projection: { jobStopPoints: 1 } },
          )
          .toArray()
      : [],
    asked.length
      ? bergaRequests()
          .find(
            { originSessionId: sessionId, teamId, createdAt: { $in: asked } },
            { projection: { stopPoints: 1 } },
          )
          .toArray()
      : [],
  ])

  return [
    ...opened.flatMap(({ jobStopPoints }) => jobStopPoints ?? []),
    ...requests.flatMap(({ stopPoints }) => stopPoints ?? []),
  ]
}
