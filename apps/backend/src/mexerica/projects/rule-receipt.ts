// References to the rules actually assembled for the first request. Rule text stays in the project.
import { config } from '@/config'
import { agentConversations, getConversationMessagesHead } from '@/lib/agent/db'
import { generalAccessOf } from '@/lib/agent/db/access'
import { AppError } from '@/lib/errors'
import { externalLinks } from '@/mexerica/internal-audience'

import { eligibleRules, ruleRevision } from './rule-validity'

import type { ProjectDoc, ProjectRule } from './schema'
import type { ProjectActor } from './service'
import type { ProjectStore } from './store'
import type { AgentConversation } from '@/lib/agent/db'

export type OpeningRules = {
  messageId: string
  included?: { id: string; revision: number }[]
}

const unavailable = () => new AppError(404, 'project_not_found', 'Project not found')

function privateOwner(project: ProjectDoc | null, userId: string): project is ProjectDoc {
  return project?.createdBy === userId && project.visibility === 'private'
}

function ownTask(
  row: AgentConversation,
  actor: Pick<ProjectActor, 'teamId' | 'userId'>,
  id: string,
) {
  return (
    row.teamId === actor.teamId &&
    row.userId === actor.userId &&
    row.mexericaProjectId === id &&
    !row.public &&
    !row.avatar &&
    !row.botTopicOf &&
    !row.external &&
    row.kind !== 'channel' &&
    !row.projectBotId &&
    !row.parentSessionId &&
    generalAccessOf(row) === 'none' &&
    !row.participantIds?.some((participant) => participant !== actor.userId)
  )
}

export async function projectRulePreview(store: ProjectStore, actor: ProjectActor, id: string) {
  const project = await store.get(actor.teamId, id)

  if (!privateOwner(project, actor.userId)) throw unavailable()

  return { rules: eligibleRules(project).map(({ text }) => ({ text })) }
}

export async function firstRuleReceipt(
  store: ProjectStore,
  actor: ProjectActor,
  id: string,
  sessionId: string,
) {
  const [project, conversation] = await Promise.all([
    store.get(actor.teamId, id),
    agentConversations().findOne({ teamId: actor.teamId, userId: actor.userId, sessionId }),
  ])

  if (
    !privateOwner(project, actor.userId) ||
    !conversation ||
    !ownTask(conversation, actor, id) ||
    (await externalLinks([sessionId])).has(sessionId)
  )
    throw unavailable()

  const opening = conversation.openingProjectRules

  if (!opening?.included) return { available: false as const }
  const [head] = await getConversationMessagesHead(sessionId, actor.userId, 1)

  if (head?.role !== 'user' || head.messageId !== opening.messageId)
    return { available: false as const }
  const current = new Map(project.rules?.map((rule) => [rule.id, rule]))

  return {
    available: true as const,
    rules: opening.included.map(({ id, revision }) => {
      const rule = current.get(id)

      return rule && ruleRevision(rule) === revision ? { text: rule.text } : { changed: true }
    }),
  }
}

/** Only the same server-identified first input can fill this once, after runtime acceptance. */
export async function openingRulesGiven(
  conversation: AgentConversation | null,
  userId: string,
  messageId: string,
  project: ProjectDoc,
  rules: ProjectRule[],
) {
  if (
    !config.projectsArea ||
    !conversation?.teamId ||
    !privateOwner(project, userId) ||
    !ownTask(conversation, { userId, teamId: project.teamId }, project._id) ||
    conversation.openingProjectRules?.messageId !== messageId ||
    (await externalLinks([conversation.sessionId])).has(conversation.sessionId)
  )
    return

  await agentConversations().updateOne(
    {
      sessionId: conversation.sessionId,
      teamId: project.teamId,
      userId,
      mexericaProjectId: project._id,
      'openingProjectRules.messageId': messageId,
      'openingProjectRules.included': { $exists: false },
    },
    {
      $set: {
        'openingProjectRules.included': rules.map((rule) => ({
          id: rule.id,
          revision: ruleRevision(rule),
        })),
      },
    },
  )
}
