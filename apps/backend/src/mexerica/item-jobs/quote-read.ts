import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { taskReports } from '@/lib/agent/task-reports'
import { canSeeProject } from '@/mexerica/projects/access'
import { deliverableVersions } from '@/mexerica/projects/deliverables/history'
import { readDeliverableVersion } from '@/mexerica/projects/deliverables/history-service'
import { deliverables, mongoDeliverableStore } from '@/mexerica/projects/deliverables/store'
import { mongoProjectStore, projects } from '@/mexerica/projects/store'

import { isQuoteJob } from './quote-attempt'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { TriggerItem } from './item'
import type { DeliverableVersionDoc } from '@/mexerica/projects/deliverables/history'
import type { DeliverableSource } from '@/mexerica/projects/deliverables/schema'

export type ItemScope = { triggerId: string; userId: string; teamId?: string; sessionId?: string }
export type ItemJob = Pick<
  AgentConversation,
  | 'sessionId'
  | 'teamId'
  | 'userId'
  | 'parentSessionId'
  | 'archivedAt'
  | 'title'
  | 'taskReport'
  | 'delegation'
  | 'projectBotId'
  | 'mexericaProjectId'
  | 'claudeCodePreviewContext'
>

export type QuoteState =
  { status: 'pending' | 'missing' | 'unconfirmed' } | { status: 'delivered'; versionId: string }

const unconfirmed = { status: 'unconfirmed' } as const

function authorMatches(row: TriggerItem, author: DeliverableSource) {
  return (
    author.by === 'bot' &&
    author.userId === row.userId &&
    author.sessionId === row.jobId &&
    author.botId === row.quote?.project?.botId
  )
}

function versionMatches(row: TriggerItem, version: DeliverableVersionDoc) {
  return (
    version._id === row.quote?.version?.versionId &&
    version.projectId === row.quote.project?.projectId &&
    version.deliverableId === row.quote.version.deliverableId &&
    version.revision === row.quote.version.revision &&
    version.kind === 'file' &&
    version.link === null &&
    authorMatches(row, version.author)
  )
}

const jobIsWorking = (job: ItemJob) =>
  Boolean(job.claudeCodePreviewContext?.activeTurnKey || job.taskReport?.status === 'waiting')

function preliminary(row: TriggerItem, job?: ItemJob): QuoteState | undefined {
  const { quote } = row

  if (!quote) return undefined
  if (row.state === 'failed' && quote.ended !== 'completed') return unconfirmed
  if (!quote.ended && job && isQuoteJob(row, job) && jobIsWorking(job)) return { status: 'pending' }
  if (row.state === 'opening' && row.leaseUntil && row.leaseUntil > new Date() && !quote.ended)
    return { status: 'pending' }

  if (
    !job ||
    !isQuoteJob(row, job) ||
    quote.ambiguous ||
    (quote.writeUnconfirmed && !quote.version) ||
    row.unstarted ||
    job.claudeCodePreviewContext?.handedOffTurnKey ||
    quote.ended === 'uncertain' ||
    job.taskReport?.status === 'ready' ||
    job.taskReport?.status === 'blocked'
  )
    return unconfirmed

  return quote.ended === 'completed' ? undefined : { status: 'pending' }
}

async function checkedQuotes(
  rows: readonly TriggerItem[],
  jobs: ReadonlyMap<string, ItemJob>,
  teamId: string,
  userId: string,
): Promise<Map<string, QuoteState>> {
  const states = new Map<string, QuoteState>()
  const candidates = rows.filter((row) => {
    if (!row.quote) return false
    const state = preliminary(row, jobs.get(row.quote.jobId))

    if (state) states.set(row._id, state)

    return !state
  })

  if (!candidates.length) return states
  const links = candidates.flatMap(({ quote }) => quote?.version ?? [])
  const ids = candidates.flatMap(({ quote }) => quote?.project?.projectId ?? [])
  const reports = candidates.flatMap(({ quote }) => jobs.get(quote!.jobId)?.taskReport?.id ?? [])
  const [member, allowedProjects, activeDocs, revisions, retained] =
    config.mexericaProjectDeliverables
      ? await Promise.all([
          getTeamMembership(userId, teamId),
          projects()
            .find(
              { teamId, _id: { $in: ids } },
              {
                projection: { visibility: 1, memberIds: 1, createdBy: 1 },
              },
            )
            .toArray(),
          deliverables()
            .find(
              {
                teamId,
                projectId: { $in: ids },
                _id: { $in: links.map((link) => link.deliverableId) },
                deletedAt: { $exists: false },
              },
              { projection: { projectId: 1 } },
            )
            .toArray(),
          deliverableVersions()
            .find(
              {
                teamId,
                projectId: { $in: ids },
                _id: { $in: links.map((link) => link.versionId) },
              },
              {
                projection: {
                  projectId: 1,
                  deliverableId: 1,
                  revision: 1,
                  kind: 1,
                  link: 1,
                  author: 1,
                },
              },
            )
            .toArray(),
          taskReports()
            .find(
              {
                teamId,
                userId,
                _id: { $in: reports },
                deliveredAt: { $exists: false },
                $or: [{ droppedAt: { $exists: true } }, { deliveryError: { $exists: true } }],
              },
              { projection: { sessionId: 1 } },
            )
            .toArray(),
        ])
      : ([null, [], [], [], []] as const)
  const visible = new Set(
    allowedProjects.filter((project) => canSeeProject(project, userId)).map(({ _id }) => _id),
  )
  const docs = new Map(activeDocs.map(({ _id, projectId }) => [_id, projectId]))
  const versions = new Map(revisions.map((version) => [version._id, version]))
  const retainedJobs = new Set(retained.map(({ sessionId }) => sessionId))

  for (const row of candidates) {
    const { project, version, jobId } = row.quote!
    let state: QuoteState = unconfirmed

    if (member && project && visible.has(project.projectId) && !retainedJobs.has(jobId)) {
      const revision = version && versions.get(version.versionId)

      if (!version) state = { status: 'missing' }
      else if (
        revision &&
        docs.get(version.deliverableId) === project.projectId &&
        versionMatches(row, revision)
      )
        state = { status: 'delivered', versionId: version.versionId }
    }
    states.set(row._id, state)
  }

  return states
}

export async function quoteStates(
  rows: readonly TriggerItem[],
  jobs: ReadonlyMap<string, ItemJob>,
  scope: ItemScope,
) {
  if (!scope.teamId || !rows.some(({ quote }) => quote)) return new Map<string, QuoteState>()

  return checkedQuotes(rows, jobs, scope.teamId, scope.userId).catch(
    () =>
      new Map(
        rows.flatMap((row) =>
          row.quote
            ? [[row._id, preliminary(row, jobs.get(row.quote.jobId)) ?? unconfirmed] as const]
            : [],
        ),
      ),
  )
}

export const quoteUnavailable = () =>
  new AppError(404, 'item_quote_unavailable', 'The quote could not be confirmed. Check the job.')

export async function openQuote(row: TriggerItem, job: ItemJob | undefined, expected: string) {
  const { quote, teamId, userId } = row

  if (
    !job ||
    !quote?.project ||
    !quote.version ||
    quote.version.versionId !== expected ||
    preliminary(row, job) ||
    !config.mexericaProjectDeliverables
  )
    throw quoteUnavailable()
  const { projectId } = quote.project
  const { deliverableId, revision } = quote.version
  const state = await checkedQuotes([row], new Map([[job.sessionId, job]]), teamId, userId)
  const member = await getTeamMembership(userId, teamId)

  if (!member || state.get(row._id)?.status !== 'delivered') throw quoteUnavailable()
  const result = await readDeliverableVersion(
    {
      projects: mongoProjectStore,
      store: {
        ...mongoDeliverableStore,
        version: async (team, project, id, rev) => {
          const version = await mongoDeliverableStore.version(team, project, id, rev)

          return version && versionMatches(row, version) ? version : null
        },
      },
      now: () => new Date(),
    },
    { teamId, userId, role: member.role },
    projectId,
    deliverableId,
    revision,
  )

  return { title: result.title, content: result.content, revision: result.revision }
}
