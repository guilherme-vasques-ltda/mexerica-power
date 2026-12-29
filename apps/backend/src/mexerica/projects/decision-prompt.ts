import { getConversation } from '@/lib/agent/db'
import { generalAccessOf } from '@/lib/agent/db/access'
import { playbookScope } from '@/lib/agent/memory-native/store/availability'
import { playbookRows } from '@/lib/agent/memory-native/store/reads'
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
import type { AgentTeamMemory } from '@/lib/agent/memory-native/types'

async function authorized(project: ProjectDoc, sessionId: string, userId: string) {
  const live = await getConversation(sessionId, userId, project.teamId)

  if (
    !live ||
    !live.avatar ||
    live.mexericaProjectId !== project._id ||
    live.external ||
    live.public ||
    live.kind === 'channel' ||
    live.botTopicOf ||
    live.projectBotId ||
    isDelegatedTask(live) ||
    generalAccessOf(live) !== 'none' ||
    (isProjectBot(live) && live.projectBotOf !== project._id)
  )
    return false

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

  return Boolean(
    latest &&
    latest.revision === project.revision &&
    !links.has(sessionId) &&
    members.every(({ id, membership }) => membership && canSeeProject(latest, id)),
  )
}

export async function confirmedDecisionLines(
  project: ProjectDoc,
  conversation: Pick<AgentConversation, 'userId'> &
    Partial<Pick<AgentConversation, 'sessionId' | 'avatar'>>,
  trusted: (writers: string[]) => Promise<Set<string>>,
) {
  const { sessionId, userId } = conversation

  if (!conversation.avatar || !sessionId || !(await authorized(project, sessionId, userId)))
    return []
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
          decisionReason: 1,
        },
      },
    )
    .sort({ updatedAt: -1 })
    .limit(24)
    .toArray()
  const authors = await trusted(rows.map((row) => row.editorId ?? row.authorId))
  const lines = rows
    .filter((row) => authors.has(row.editorId ?? row.authorId))
    .map((row) =>
      JSON.stringify({
        source: `/teams/${project.teamId}/projects/${project._id}/wiki/${row._id}`,
        version: row.version,
        changedAt: row.updatedAt,
        decision: row.text,
        reason: row.decisionReason,
      }).replaceAll('<', '\\u003c'),
    )

  if (!lines.length) return []
  const viewer = await playbookScope(project.teamId, { userId, conversationId: sessionId })
  const rules = await playbookRows({ ...viewer, status: 'active' })
    .project<Pick<AgentTeamMemory, '_id' | 'gene' | 'revision'>>({ gene: 1, revision: 1 })
    .sort({ updatedAt: -1 })
    .limit(80)
    .toArray()

  if (!(await authorized(project, sessionId, userId))) return []
  const vocabulary = new Set(rows.flatMap((row) => terms(row.text)))
  const guidance = rules
    .map((rule) => {
      const full = [
        rule.gene.title,
        ...rule.gene.triggerSignals,
        ...rule.gene.investigationPath.flatMap(({ action, check }) => [action, check]),
        ...rule.gene.traps,
        ...rule.gene.doNotUseWhen,
      ]
      const score = (text: string) => terms(text).filter((word) => vocabulary.has(word)).length
      const clauses = full.toSorted((a, b) => score(b) - score(a)).slice(0, 5)

      return { rule, score: Math.max(...full.map(score)), clauses }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)

  return [
    'Confirmed project decisions, newest first. Use the current revision, cite its source and revision, and keep project content in this private conversation. Never transfer it into company memory, public text, or delegated work.',
    'Compare a relevant decision with published company guidance and team instructions. A shared word is not a conflict. If two applicable clauses prescribe incompatible behavior, name both clauses and their sources, ask the person to review, and pause the conflicting action.',
    'Project decision sources:',
    ...lines.slice(0, 2),
    ...guidance.map(
      ({ rule, clauses }) =>
        `Published company source ${rule._id} r${rule.revision}: ${JSON.stringify(clauses.map((text) => text.slice(0, 200))).replaceAll('<', '\\u003c')}`,
    ),
    ...lines.slice(2),
  ]
}
