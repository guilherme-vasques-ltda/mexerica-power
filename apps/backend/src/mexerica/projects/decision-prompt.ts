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
import type { PublishedGuidance } from '@/lib/agent/memory-slots/types-records'

const filler = new Set(
  'ao aos os as de da do dos das em no na nos nas ou se um uma para por com sem como que nao nem ser deve devem todo toda todos todas an the and for with not must to in of is'.split(
    ' ',
  ),
)

/** Keep the source together: exceptions and checks may refer back to its title. */
export function decisionGuidance(decisions: string[], rules: PublishedGuidance[]) {
  const vocabulary = new Set(
    decisions
      .flatMap(terms)
      .filter((word) => word.length > 1 && /\p{L}/u.test(word) && !filler.has(word)),
  )
  const score = (text: string) => terms(text).filter((word) => vocabulary.has(word)).length

  return rules
    .map((rule) => {
      const ranked = rule.clauses
        .map((text) => ({ text, score: score(text) }))
        .sort((a, b) => b.score - a.score)

      return {
        rule,
        score: ranked[0]?.score ?? 0,
        clauses: ranked.slice(0, 5).map(({ text }) => text),
      }
    })
    .filter((source) => source.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
}

async function authorized(project: ProjectDoc, sessionId: string, userId: string) {
  const live = await getConversation(sessionId, userId, project.teamId)

  // A cited Agent's side conversation (MEP-2961): only the server's mark, in its owner's own project.
  const visit =
    live?.projectVisit?.projectId === project._id &&
    project.visibility === 'private' &&
    project.createdBy === userId

  if (
    !live ||
    !(live.avatar || visit) ||
    live.mexericaProjectId !== project._id ||
    live.external ||
    live.public ||
    live.kind === 'channel' ||
    (live.botTopicOf && !visit) ||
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
    Partial<Pick<AgentConversation, 'sessionId' | 'avatar' | 'memoryProvider' | 'projectVisit'>>,
  trusted: (writers: string[]) => Promise<Set<string>>,
): Promise<{ lines: string[]; withheld: number }> {
  const { sessionId, userId } = conversation
  const none = { lines: [], withheld: 0 }

  if (
    !(conversation.avatar || conversation.projectVisit) ||
    !sessionId ||
    !(await authorized(project, sessionId, userId))
  )
    return none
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
  const confirmed = rows.filter((row) => authors.has(row.editorId ?? row.authorId))
  const lines = confirmed.map((row) =>
    JSON.stringify({
      source: `/teams/${project.teamId}/projects/${project._id}/wiki/${row._id}`,
      version: row.version,
      changedAt: row.updatedAt,
      decision: row.text,
      reason: row.decisionReason,
    }).replaceAll('<', '\\u003c'),
  )

  const withheld = rows.length - lines.length

  if (!lines.length)
    return withheld && (await authorized(project, sessionId, userId)) ? { lines, withheld } : none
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

  if (!(await authorized(project, sessionId, userId))) return none
  const guidance = decisionGuidance(
    confirmed.map((row) => row.text),
    rules,
  )

  const said = [
    'Confirmed project decisions, newest first. Use the current revision within the standing project instructions and rules. Cite its source and revision, and keep project content in this private conversation. Never transfer it into company memory, public text, or delegated work.',
    'Check applicable team instructions and published Wiki pages within allowed sources. A shared word is not a conflict. If two applicable clauses prescribe incompatible behavior, name both clauses and their sources, ask the person to review, and pause the conflicting action.',
    'Project decision sources:',
    ...lines.slice(0, 2),
    ...guidance.map(playbookExcerpt),
    ...lines.slice(2),
  ]

  return { lines: said, withheld }
}

export function playbookExcerpt({ rule, clauses }: ReturnType<typeof decisionGuidance>[number]) {
  const excerpts = clauses.map((text) => (text.length > 200 ? `${text.slice(0, 199)}…` : text))

  return `Team Playbook ${rule.id} r${rule.revision} (partial lead, verify exceptions before use): ${JSON.stringify(excerpts).replaceAll('<', '\\u003c')}`
}
