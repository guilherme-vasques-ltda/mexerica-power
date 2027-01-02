// The side conversation where a cited Agent answers for one project (MEP-2961): a topic of that
// Agent, so its engine, account, computer and connections are its own. The server marks it and keeps
// it held to the project for good, so leaving never widens what it reaches.
import { stopArchivedTurns } from '@/lib/agent/archive-cleanup'
import { setConversationArchived, restoreArchivedConversation } from '@/lib/agent/db/archive'
import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'
import { createBotTopic } from '@/mexerica/bot-topics/store'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { holdToProject } from '../held-limit'

import type { AgentConversation } from '@/lib/agent/db/shared'

type Of = { userId: string; teamId: string; projectId: string }

const find = ({ userId, teamId, projectId }: Of, agentId: string) =>
  agentConversations().findOne({
    userId,
    teamId,
    botTopicOf: agentId,
    'projectVisit.projectId': projectId,
  })

let indexed: Promise<unknown> | undefined

const setupIndex = () => {
  indexed ??= agentConversations()
    .createIndex(
      { teamId: 1, 'projectVisit.projectId': 1, botTopicOf: 1 },
      {
        name: 'one_visit_per_project_agent',
        unique: true,
        partialFilterExpression: {
          'projectVisit.projectId': { $exists: true },
          botTopicOf: { $exists: true },
        },
      },
    )
    .catch((error: unknown) => {
      indexed = undefined
      throw error
    })

  return indexed
}

export async function openVisit(
  scope: Of,
  bot: AgentConversation & { teamId: string },
  title: string,
  locale?: string,
): Promise<AgentConversation> {
  const { userId, teamId, projectId } = scope

  await setupIndex()
  let visit = await find(scope, bot.sessionId)

  if (!visit) {
    const { sessionId } = await createBotTopic(bot, { locale })

    // The limit is on record before the mark: a crash between the two leaves it narrower.
    await holdToProject({ sessionId, teamId, userId, projectId })
    try {
      await agentConversations().updateOne(
        { sessionId, teamId, userId },
        {
          $set: {
            projectVisit: { projectId, visitId: sessionId },
            mexericaProjectId: projectId,
            title,
          },
        },
      )
    } catch (error) {
      if (!isDuplicateKey(error)) throw error
      await setConversationArchived(sessionId, true, { source: 'user', userId })
    }
    visit = await find(scope, bot.sessionId)
    if (!visit) throw new Error('The Agent’s conversation for the project could not be made')
  }
  if (visit.archivedAt)
    await restoreArchivedConversation(visit.sessionId, { source: 'user', userId })
  if (visit.mexericaProjectId !== projectId)
    await agentConversations().updateOne(
      { sessionId: visit.sessionId, teamId, userId },
      { $set: { mexericaProjectId: projectId } },
    )

  return { ...visit, mexericaProjectId: projectId, archivedAt: undefined }
}

/** An Agent left, or the project stopped being its person's alone, or is gone. */
export async function retireVisits(teamId: string, projectId: string, agentId?: string) {
  const visits = await agentConversations()
    .find(
      {
        teamId,
        'projectVisit.projectId': projectId,
        ...(agentId ? { botTopicOf: agentId } : {}),
      },
      { projection: { sessionId: 1, userId: 1 } },
    )
    .toArray()

  for (const { sessionId, userId } of visits)
    await setConversationArchived(sessionId, true, { source: 'user', userId }).catch(
      (error: unknown) => {
        logError('mexerica.projects.visit_archive_failed', error, { session_id: sessionId })
      },
    )
  // A turn still answering for the project stops too.
  await stopArchivedTurns(visits.map((one) => one.sessionId))
}
