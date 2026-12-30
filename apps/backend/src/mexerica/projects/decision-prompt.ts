// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getConversation } from '@/lib/agent/db'
import { generalAccessOf } from '@/lib/agent/db/access'
import { resolveTurnProvider } from '@/lib/agent/memory-slots/runtime'
import { getTeamMembership } from '@/lib/identity/teams'
import { externalLinks } from '@/mexerica/internal-audience'
import { entries, terms } from '@/mexerica/notebooks/store'

import { isDelegatedTask } from '../agent-prompt/roles'

import { canSeeProject } from './access'
import { isProjectBot } from './bot-marker'
import { decisionScope } from './decision-store'
import { mongoProjectStore } from './store'

import type { ProjectDoc } from './schema'
import type { AgentConversation } from '@/lib/agent/db'

export const unverifiedDecision =
  'Project decision excerpts are limited. Verify the current version of an unlisted decision at its authorized source before relying on it. If that is unavailable, treat the decision as unverified and keep earlier details out of your response and actions. An omitted source is no evidence of withdrawal.'

export function decisionConversation(
  live: AgentConversation | null,
  projectId: string,
): live is AgentConversation {
  return (
    live !== null &&
    Boolean(live.avatar) &&
    live.mexericaProjectId === projectId &&
    !live.external &&
    !live.public &&
    live.kind !== 'channel' &&
    !live.botTopicOf &&
    !live.projectBotId &&
    !isDelegatedTask(live) &&
    generalAccessOf(live) === 'none' &&
    (!isProjectBot(live) || live.projectBotOf === projectId)
  )
}

async function decisionAccessState(project: ProjectDoc, sessionId: string, userId: string) {
  const live = await getConversation(sessionId, userId, project.teamId)

  if (!decisionConversation(live, project._id)) return 'denied'

  const [links, latest, members] = await Promise.all([
    externalLinks([sessionId]),
    mongoProjectStore.get(project.teamId, project._id),
    Promise.all(
      [userId, ...(live.participantIds ?? [])].map(async (id) => ({
        id,
        membership: await getTeamMembership(id, project.teamId),
      })),
    ),
  ])

  if (
    !latest ||
    links.has(sessionId) ||
    !members.every(({ id, membership }) => membership && canSeeProject(latest, id))
  )
    return 'denied'

  return latest.revision === project.revision &&
    (latest.decisionWriteSerial ?? 0) === (project.decisionWriteSerial ?? 0)
    ? 'current'
    : 'changed'
}

export async function confirmedDecisionLines(
  project: ProjectDoc,
  conversation: Pick<AgentConversation, 'userId'> &
    Partial<Pick<AgentConversation, 'sessionId' | 'avatar' | 'memoryProvider'>>,
  trusted: (writers: string[]) => Promise<Set<string>>,
) {
  const { sessionId, userId } = conversation

  if (!conversation.avatar || !sessionId) return null
  const before = await decisionAccessState(project, sessionId, userId)

  if (before !== 'current') return before === 'denied' ? null : []
  const scope = decisionScope(project.teamId, project._id)
  const rows = await entries()
    .find(
      { ...scope, decisionSubject: { $type: 'string' } },
      {
        projection: {
          text: 1,
          version: 1,
          editorId: 1,
          authorId: 1,
          updatedAt: 1,
        },
      },
    )
    .sort({ updatedAt: -1 })
    .limit(24)
    .toArray()
  const authors = await trusted(rows.map((row) => row.editorId ?? row.authorId))
  const readable = rows.filter((row) => authors.has(row.editorId ?? row.authorId))
  const lines = readable.map((row) =>
    JSON.stringify({
      source: `/teams/${project.teamId}/projects/${project._id}/wiki/${row._id}`,
      version: row.version,
      changedAt: row.updatedAt,
      decision: row.text,
    }).replaceAll('<', '\\u003c'),
  )

  if (!lines.length) return []
  const resolution = await resolveTurnProvider(conversation, { teamId: project.teamId })
  const rules =
    resolution.kind === 'active'
      ? ((await resolution.provider.records?.publishedGuidance?.({
          teamId: project.teamId,
          userId,
          conversationId: sessionId,
          limit: 80,
        })) ?? [])
      : []

  const after = await decisionAccessState(project, sessionId, userId)

  if (after !== 'current') return after === 'denied' ? null : []
  const vocabulary = new Set(readable.flatMap((row) => terms(row.text)))
  const score = (text: string) => terms(text).filter((word) => vocabulary.has(word)).length
  const guidance = rules
    .map((rule) => {
      const clauses = rule.clauses.toSorted((a, b) => score(b) - score(a)).slice(0, 5)

      return { rule, score: Math.max(...rule.clauses.map(score)), clauses }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)

  return [
    'Confirmed project decisions, newest first. Use the current revision within the standing project instructions and rules. Cite its source and revision, and keep project content in this private conversation. Never transfer it into company memory, public text, or delegated work.',
    'For each listed source, this entire revision replaces the earlier ones, including in messages, summaries and memory. Do not carry forward or repeat a superseded value or a condition missing from the current revision.',
    unverifiedDecision,
    'Compare a relevant decision with published company guidance and team instructions. A shared word is not a conflict. If two applicable clauses prescribe incompatible behavior, name both clauses and their sources, ask the person to review, and pause the conflicting action.',
    'Project decision sources:',
    ...lines.slice(0, 2),
    ...guidance.map(
      ({ rule, clauses }) =>
        `Published company source ${rule.id} r${rule.revision}: ${JSON.stringify(clauses.map((text) => text.slice(0, 200))).replaceAll('<', '\\u003c')}`,
    ),
    ...lines.slice(2),
  ]
}
