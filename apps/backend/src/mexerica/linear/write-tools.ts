/* eslint-disable max-lines -- Eleven write tools share compact explicit mappers and guards. */
// The Linear write tools: creating issues and comments in the direct chat (or outside it with
// a provenance stamp), and every other mutation only in the direct chat with a verified actor.
import { getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { appendProvenanceStamp } from '../connector-provenance'

import { linearItemLinks } from './store'
import { LinearApiError } from './api'
import {
  OPERATION_LEASE_MS,
  findConversationItemLink,
  finishLinearOperation,
  internalConversationUrl,
  linkConversationResource,
  openLinearOperation,
  releaseLinearOperation,
  renewLinearOperation,
  resolveLinearOperation,
  saveConversationItemLink,
  saveLinearOperationPartial,
  savePrItemLink,
  stableArgsHash,
} from './links'
import { issueReferenceId, queryLinear } from './tool-runtime'
import { prepareAndCheckWrite } from './write-guards'
import {
  ATTACHMENT_GITHUB_PR_MUTATION,
  ATTACHMENT_GITLAB_MR_MUTATION,
  ATTACHMENT_URL_MUTATION,
  COMMENT_BY_ID_QUERY,
  COMMENT_CREATE_MUTATION,
  ISSUE_ADD_LABEL_MUTATION,
  ISSUE_BY_ID_QUERY,
  ISSUE_CREATE_MUTATION,
  ISSUE_LABEL_CREATE_MUTATION,
  ISSUE_RELATION_BY_ID_QUERY,
  ISSUE_RELATION_CREATE_MUTATION,
  ISSUE_REMOVE_LABEL_MUTATION,
  ISSUE_UPDATE_MUTATION,
  ISSUE_WRITE_CONTEXT_QUERY,
  LABEL_BY_ID_QUERY,
  PROJECT_UPDATE_BY_ID_QUERY,
  PROJECT_UPDATE_CREATE_MUTATION,
  TEAM_ID_QUERY,
  TEAM_LABELS_QUERY,
  TEAM_STATES_QUERY,
} from './write-queries'

import type { LinearAccessAccount } from './access'
import type { PriorOperation } from './links'
import type { WriteArgs } from './write-guards'
import type { LinearToolDeps } from './tool-runtime'
import type { ResolvedProvenance } from '../connector-provenance'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type IssueContext = {
  id: string
  identifier: string
  title: string
  url: string
  team?: { id: string; name: string; key: string } | null
  state?: { id: string; name: string; type: string } | null
  labels?: { nodes?: { id: string; name: string }[] } | null
}

type WriteIssue = {
  id: string
  identifier: string
  title: string
  url: string
  priority?: number | null
  priorityLabel?: string | null
  state?: { id: string; name: string; type: string } | null
  assignee?: { id: string; name: string | null } | null
  team?: { id: string; name: string; key: string } | null
  project?: { id: string; name: string } | null
  cycle?: { id: string; name: string; number?: number | null } | null
  labels?: { nodes?: { id: string; name: string }[] } | null
}

type WriteLabel = { id: string; name: string; color?: string | null }
type WriteProjectUpdate = {
  id: string
  body: string
  health?: string | null
  url?: string | null
  createdAt?: string
}
type WriteComment = { id: string; body: string; url?: string | null; createdAt?: string }
type WriteRelation = {
  id: string
  type: string
  relatedIssue?: { id: string; identifier: string; title: string } | null
}

type OperationRun = { clientId: string; resumed: boolean; prior?: PriorOperation }

const PREVIOUS_CREATED_WARNING =
  'The text of this call was not published; the previous one was already there.'
const previousCreated = { alreadyCreated: true, warning: PREVIOUS_CREATED_WARNING }

function issueOut(issue: WriteIssue) {
  return {
    id: issue.id,
    identifier: issue.identifier,
    title: issue.title,
    url: issue.url,
    state: issue.state
      ? { id: issue.state.id, name: issue.state.name, type: issue.state.type }
      : null,
    assignee: issue.assignee ? { id: issue.assignee.id, name: issue.assignee.name ?? null } : null,
    team: issue.team ? { id: issue.team.id, name: issue.team.name, key: issue.team.key } : null,
    project: issue.project ? { id: issue.project.id, name: issue.project.name } : null,
    cycle: issue.cycle
      ? { id: issue.cycle.id, name: issue.cycle.name, number: issue.cycle.number ?? null }
      : null,
    labels: (issue.labels?.nodes ?? []).map((label) => ({ id: label.id, name: label.name })),
    priority: issue.priority ?? null,
    priorityLabel: issue.priorityLabel ?? null,
  }
}

const fail = (message = 'Linear rejected the change.') =>
  new AppError(502, 'linear_failed', message)

function assertSuccess<T extends { success?: boolean }>(
  payload: T | null | undefined,
  message?: string,
): T {
  if (!payload?.success) throw fail(message)

  return payload
}

async function findCreatedEntity<T>(
  account: LinearAccessAccount,
  document: string,
  field: string,
  id: string,
  deps: LinearToolDeps,
): Promise<T | null> {
  try {
    const data = await queryLinear<Record<string, T | null>>(account, document, { id }, deps)

    return data[field] ?? null
  } catch (error) {
    if (error instanceof AppError && error.code === 'linear_not_found') return null
    if (
      error instanceof LinearApiError &&
      (error.notFound || (error.status === 400 && !error.planLimit))
    )
      return null
    throw error
  }
}

type PriorLookup<T> = { item: T | null; reused: boolean }

async function findPriorCreated<T>(
  run: OperationRun,
  findById: (id: string) => Promise<T | null>,
  options: { requireSameArgs?: boolean } = {},
): Promise<PriorLookup<T>> {
  const prior = run.prior

  if (!prior) return { item: null, reused: false }
  if (options.requireSameArgs && !prior.sameArgs) {
    await resolveLinearOperation(prior.record)

    return { item: null, reused: false }
  }
  const item = await findById(prior.clientId)

  await resolveLinearOperation(prior.record)

  return { item, reused: Boolean(item) && !prior.sameArgs }
}

const uncertainOperation = () =>
  new AppError(409, 'linear_uncertain', 'Linear may have created it; check before trying again.')
const isUncertainError = (error: unknown) =>
  (error instanceof AppError &&
    (error.details as { uncertain?: boolean } | undefined)?.uncertain === true) ||
  (error instanceof LinearApiError && error.status >= 500)

async function createOrFindCreated<T>(
  create: () => Promise<T>,
  find: () => Promise<T | null>,
): Promise<T> {
  try {
    return await create()
  } catch (error) {
    const conflict =
      (error instanceof AppError && error.code === 'linear_conflict') ||
      (error instanceof LinearApiError && error.alreadyExists)

    if (conflict) {
      const existing = await find()

      if (existing) return existing
      throw error
    }
    if (!isUncertainError(error)) throw error
    try {
      const existing = await find()

      if (existing) return existing
    } catch {
      throw uncertainOperation()
    }
    throw uncertainOperation()
  }
}

async function resolveIssue(
  account: LinearAccessAccount,
  ref: string,
  deps: LinearToolDeps,
): Promise<IssueContext> {
  const data = await queryLinear<{ issue: IssueContext | null }>(
    account,
    ISSUE_WRITE_CONTEXT_QUERY,
    { id: issueReferenceId(ref) },
    deps,
  )

  if (!data.issue) throw new AppError(404, 'linear_not_found', 'Linear issue not found.')

  return data.issue
}

async function resolveTeamId(
  account: LinearAccessAccount,
  ref: string,
  deps: LinearToolDeps,
): Promise<string> {
  const data = await queryLinear<{ team: { id: string } | null }>(
    account,
    TEAM_ID_QUERY,
    { id: ref },
    deps,
  )

  if (!data.team) throw new AppError(404, 'linear_not_found', 'Linear team not found.')

  return data.team.id
}

async function withOperation<T>(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  operation: string,
  target: string,
  args: Record<string, unknown>,
  deps: LinearToolDeps,
  work: (
    partial: Record<string, unknown>,
    savePartial: (patch: Record<string, unknown>) => Promise<void>,
    run: OperationRun,
  ) => Promise<T>,
  priorPrefix?: string,
): Promise<T> {
  const leaseMs = deps.operationLeaseMs ?? OPERATION_LEASE_MS
  const renewMs = deps.operationRenewMs ?? Math.max(10, Math.floor(leaseMs / 3))
  const opened = await openLinearOperation({
    ctx,
    account,
    operation,
    target,
    argsHash: stableArgsHash(args),
    leaseMs,
    now: deps.now?.(),
    ...(priorPrefix ? { priorPrefix } : {}),
  })

  if (opened.cached) return opened.result as T
  let owned = true
  let stopped = false
  let renewal: Promise<void> | null = null
  const timer = setInterval(() => {
    if (stopped || !owned || renewal) return
    const now = deps.now?.() ?? Date.now()

    renewal = renewLinearOperation(opened.record, leaseMs, now)
      .then((renewed) => {
        if (!renewed) owned = false
      })
      .catch(() => {
        owned = false
      })
      .finally(() => {
        renewal = null
      })
  }, renewMs)

  timer.unref?.()
  const stopRenewal = async () => {
    stopped = true
    clearInterval(timer)
    await renewal
  }
  let result: T | undefined
  let failure: { error: unknown } | null = null

  try {
    result = await work(
      opened.partial ?? {},
      async (patch) => {
        await saveLinearOperationPartial(opened.record, patch)
      },
      {
        clientId: opened.record.clientId ?? '',
        resumed: opened.resumed,
        ...(opened.prior ? { prior: opened.prior } : {}),
      },
    )
  } catch (error) {
    failure = { error }
  } finally {
    await stopRenewal()
  }
  if (failure) {
    if (owned) await releaseLinearOperation(opened.record).catch(() => undefined)
    throw failure.error
  }
  if (owned) await finishLinearOperation(opened.record, result)

  return result as T
}

type CreateIssueArgs = WriteArgs['createIssue']
export async function createIssueTool(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  args: CreateIssueArgs,
  deps: LinearToolDeps,
): Promise<Record<string, unknown>> {
  const { provenance } = await prepareAndCheckWrite(ctx, account, deps, 'content')
  const description =
    provenance.kind !== 'owner_direct'
      ? args.description
        ? stamp(args.description, provenance)
        : stamp('', provenance)
      : args.description

  return withOperation(
    ctx,
    account,
    'create_issue',
    `team:${args.team}:${args.title}`,
    args as unknown as Record<string, unknown>,
    deps,
    async (partial, savePartial, run) => {
      let issue = partial.issue as WriteIssue | null | undefined
      let reused = false
      const findCurrent = () =>
        findCreatedEntity<WriteIssue>(account, ISSUE_BY_ID_QUERY, 'issue', run.clientId, deps)

      if (!issue && run.prior) {
        const prior = await findPriorCreated(run, (id) =>
          findCreatedEntity<WriteIssue>(account, ISSUE_BY_ID_QUERY, 'issue', id, deps),
        )

        issue = prior.item ?? undefined
        reused = prior.reused
      }
      if (!issue && run.resumed) {
        issue = (await findCurrent()) ?? undefined
      }
      if (issue) await savePartial({ issue })
      if (!issue) {
        const teamId = await resolveTeamId(account, args.team, deps)
        const input: Record<string, unknown> = {
          id: run.clientId,
          teamId,
          title: args.title,
        }

        if (description) input.description = description
        if (args.assigneeId) input.assigneeId = args.assigneeId
        if (args.priority !== undefined) input.priority = args.priority
        if (args.labelIds?.length) input.labelIds = args.labelIds
        if (args.projectId) input.projectId = args.projectId
        if (args.cycleId) input.cycleId = args.cycleId
        if (args.parentId) input.parentId = args.parentId
        if (args.stateId) input.stateId = args.stateId
        if (args.estimate !== undefined) input.estimate = args.estimate
        if (args.dueDate) input.dueDate = args.dueDate
        issue = await createOrFindCreated(async () => {
          const data = await queryLinear<{
            issueCreate?: { success?: boolean; issue?: WriteIssue | null }
          }>(account, ISSUE_CREATE_MUTATION, { input }, deps)
          const payload = assertSuccess(data.issueCreate, 'Linear did not create the issue.')

          if (!payload.issue) throw fail('Linear did not return the new issue.')

          return payload.issue
        }, findCurrent)
        await savePartial({ issue })
      }
      const conversation = await getConversationBySessionId(ctx.sessionId)

      if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')

      await linkConversationResource(conversation, account, issue)

      return { issue: issueOut(issue), ...(reused ? previousCreated : {}) }
    },
    `${account.id}:create_issue:team:${args.team}`,
  )
}

function stamp(text: string, provenance: ResolvedProvenance): string {
  return provenance.kind === 'owner_direct'
    ? text
    : appendProvenanceStamp(text, provenance, { format: 'markdown' })
}

type CreateLabelArgs = WriteArgs['createLabel']
export async function createLabelTool(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  args: CreateLabelArgs,
  deps: LinearToolDeps,
): Promise<Record<string, unknown>> {
  const { provenance } = await prepareAndCheckWrite(ctx, account, deps, 'content')
  const description =
    provenance.kind !== 'owner_direct'
      ? stamp(args.description ?? '', provenance)
      : args.description

  return withOperation(
    ctx,
    account,
    'create_label',
    `team:${args.team}:${args.name}`,
    args as unknown as Record<string, unknown>,
    deps,
    async (partial, savePartial, run) => {
      let label = partial.label as WriteLabel | null | undefined
      let reused = false
      const findCurrent = () =>
        findCreatedEntity<WriteLabel>(account, LABEL_BY_ID_QUERY, 'issueLabel', run.clientId, deps)

      if (!label && run.prior) {
        const prior = await findPriorCreated(run, (id) =>
          findCreatedEntity<WriteLabel>(account, LABEL_BY_ID_QUERY, 'issueLabel', id, deps),
        )

        label = prior.item ?? undefined
        reused = prior.reused
      }
      if (!label && run.resumed) {
        label = (await findCurrent()) ?? undefined
      }
      if (label) await savePartial({ label })
      if (!label) {
        const teamId = await resolveTeamId(account, args.team, deps)
        const input: Record<string, unknown> = {
          id: run.clientId,
          teamId,
          name: args.name,
        }

        if (args.color) input.color = args.color
        if (description) input.description = description
        label = await createOrFindCreated(async () => {
          const data = await queryLinear<{
            issueLabelCreate?: {
              success?: boolean
              issueLabel?: WriteLabel | null
            }
          }>(account, ISSUE_LABEL_CREATE_MUTATION, { input }, deps)
          const payload = assertSuccess(data.issueLabelCreate, 'Linear did not create the label.')

          if (!payload.issueLabel) throw fail('Linear did not return the new label.')

          return payload.issueLabel
        }, findCurrent)
        await savePartial({ label })
      }

      return {
        label: {
          id: label.id,
          name: label.name,
          color: label.color ?? null,
        },
        ...(reused ? previousCreated : {}),
      }
    },
    `${account.id}:create_label:team:${args.team}`,
  )
}

type ProjectUpdateArgs = WriteArgs['projectUpdate']
export async function projectUpdateTool(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  args: ProjectUpdateArgs,
  deps: LinearToolDeps,
): Promise<Record<string, unknown>> {
  const { provenance } = await prepareAndCheckWrite(ctx, account, deps, 'content')
  const body = provenance.kind !== 'owner_direct' ? stamp(args.body ?? '', provenance) : args.body

  if (!body)
    throw new AppError(400, 'invalid_request', 'Project update body is required in a direct chat.')

  return withOperation(
    ctx,
    account,
    'project_update',
    `project:${args.project}`,
    args as unknown as Record<string, unknown>,
    deps,
    async (partial, savePartial, run) => {
      let update = partial.update as WriteProjectUpdate | null | undefined
      let reused = false
      const findCurrent = () =>
        findCreatedEntity<WriteProjectUpdate>(
          account,
          PROJECT_UPDATE_BY_ID_QUERY,
          'projectUpdate',
          run.clientId,
          deps,
        )

      if (!update && run.prior) {
        const prior = await findPriorCreated(
          run,
          (id) =>
            findCreatedEntity<WriteProjectUpdate>(
              account,
              PROJECT_UPDATE_BY_ID_QUERY,
              'projectUpdate',
              id,
              deps,
            ),
          { requireSameArgs: true },
        )

        update = prior.item ?? undefined
        reused = prior.reused
      }
      if (!update && run.resumed) {
        update = (await findCurrent()) ?? undefined
      }
      if (update) await savePartial({ update })
      if (!update) {
        const input: Record<string, unknown> = {
          id: run.clientId,
          projectId: args.project,
          body,
        }

        if (args.health) input.health = args.health
        update = await createOrFindCreated(async () => {
          const data = await queryLinear<{
            projectUpdateCreate?: {
              success?: boolean
              projectUpdate?: WriteProjectUpdate | null
            }
          }>(account, PROJECT_UPDATE_CREATE_MUTATION, { input }, deps)
          const payload = assertSuccess(data.projectUpdateCreate, 'Linear did not post the update.')

          if (!payload.projectUpdate) throw fail('Linear did not return the project update.')

          return payload.projectUpdate
        }, findCurrent)
        await savePartial({ update })
      }

      return { projectUpdate: update, ...(reused ? previousCreated : {}) }
    },
  )
}

type CommentArgs = WriteArgs['comment']
export async function commentTool(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  args: CommentArgs,
  deps: LinearToolDeps,
): Promise<Record<string, unknown>> {
  const { provenance } = await prepareAndCheckWrite(ctx, account, deps, 'content')
  const body = provenance.kind !== 'owner_direct' ? stamp(args.body, provenance) : args.body

  return withOperation(
    ctx,
    account,
    'comment',
    `issue:${issueReferenceId(args.issue)}`,
    args as unknown as Record<string, unknown>,
    deps,
    async (partial, savePartial, run) => {
      let comment = partial.comment as WriteComment | null | undefined
      let reused = false
      const findCurrent = () =>
        findCreatedEntity<WriteComment>(account, COMMENT_BY_ID_QUERY, 'comment', run.clientId, deps)

      if (!comment && run.prior) {
        const prior = await findPriorCreated(
          run,
          (id) =>
            findCreatedEntity<WriteComment>(account, COMMENT_BY_ID_QUERY, 'comment', id, deps),
          { requireSameArgs: true },
        )

        comment = prior.item ?? undefined
        reused = prior.reused
      }
      if (!comment && run.resumed) {
        comment = (await findCurrent()) ?? undefined
      }
      if (comment) await savePartial({ comment })
      if (!comment) {
        const issue = await resolveIssue(account, args.issue, deps)
        const input: Record<string, unknown> = {
          id: run.clientId,
          issueId: issue.id,
          body,
        }

        if (args.parentId) input.parentId = args.parentId
        comment = await createOrFindCreated(async () => {
          const data = await queryLinear<{
            commentCreate?: {
              success?: boolean
              comment?: WriteComment | null
            }
          }>(account, COMMENT_CREATE_MUTATION, { input }, deps)
          const payload = assertSuccess(data.commentCreate, 'Linear did not create the comment.')

          if (!payload.comment) throw fail('Linear did not return the comment.')

          return payload.comment
        }, findCurrent)
        await savePartial({ comment })
      }

      return { comment, ...(reused ? previousCreated : {}) }
    },
  )
}

type UpdateIssueArgs = WriteArgs['updateIssue']
export async function updateIssueTool(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  args: UpdateIssueArgs,
  deps: LinearToolDeps,
): Promise<Record<string, unknown>> {
  await prepareAndCheckWrite(ctx, account, deps, 'direct')

  return withOperation(
    ctx,
    account,
    'update_issue',
    `issue:${issueReferenceId(args.issue)}`,
    args as unknown as Record<string, unknown>,
    deps,
    async (partial) => {
      const cached = partial.issue as WriteIssue | undefined

      if (cached) return { issue: issueOut(cached) }
      const issue = await resolveIssue(account, args.issue, deps)
      const input: Record<string, unknown> = {}

      if (args.title !== undefined) input.title = args.title
      if (args.description !== undefined) input.description = args.description
      if (args.assigneeId !== undefined) input.assigneeId = args.assigneeId
      if (args.priority !== undefined) input.priority = args.priority
      if (args.estimate !== undefined) input.estimate = args.estimate
      if (args.dueDate !== undefined) input.dueDate = args.dueDate
      if (args.parentId !== undefined) input.parentId = args.parentId
      const data = await queryLinear<{
        issueUpdate?: { success?: boolean; issue?: WriteIssue | null }
      }>(account, ISSUE_UPDATE_MUTATION, { id: issue.id, input }, deps)
      const payload = assertSuccess(data.issueUpdate, 'Linear did not update the issue.')

      if (!payload.issue) throw fail('Linear did not return the updated issue.')

      return { issue: issueOut(payload.issue) }
    },
  )
}

type SetStatusArgs = WriteArgs['setStatus']
export async function setStatusTool(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  args: SetStatusArgs,
  deps: LinearToolDeps,
): Promise<Record<string, unknown>> {
  await prepareAndCheckWrite(ctx, account, deps, 'direct')

  return withOperation(
    ctx,
    account,
    'set_status',
    `issue:${issueReferenceId(args.issue)}`,
    args as unknown as Record<string, unknown>,
    deps,
    async (partial, savePartial) => {
      const cached = partial.issue as WriteIssue | undefined

      if (cached) return { issue: issueOut(cached) }
      const issue = await resolveIssue(account, args.issue, deps)

      if (!issue.team) throw fail('Linear issue has no team.')
      const states = await queryLinear<{
        workflowStates?: {
          nodes?: { id: string; name: string; type: string; position?: number }[]
        }
      }>(account, TEAM_STATES_QUERY, { team: issue.team.id }, deps)
      const list = (states.workflowStates?.nodes ?? []).toSorted(
        (a, b) => (a.position ?? 0) - (b.position ?? 0),
      )
      const wanted = args.state.trim().toLowerCase()
      const byId = list.find((state) => state.id === args.state)
      const byName = list.find((state) => state.name.toLowerCase() === wanted)
      const byType = list.find((state) => state.type.toLowerCase() === wanted)
      const state = byId ?? byName ?? byType

      if (!state)
        throw new AppError(404, 'linear_not_found', `Linear state not found: ${args.state}`)
      const data = await queryLinear<{
        issueUpdate?: { success?: boolean; issue?: WriteIssue | null }
      }>(account, ISSUE_UPDATE_MUTATION, { id: issue.id, input: { stateId: state.id } }, deps)
      const payload = assertSuccess(data.issueUpdate, 'Linear did not change the state.')

      if (!payload.issue) throw fail('Linear did not return the updated issue.')

      return { issue: issueOut(payload.issue) }
    },
  )
}

type SetLabelsArgs = WriteArgs['setLabels']
export async function setLabelsTool(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  args: SetLabelsArgs,
  deps: LinearToolDeps,
): Promise<Record<string, unknown>> {
  await prepareAndCheckWrite(ctx, account, deps, 'direct')

  return withOperation(
    ctx,
    account,
    'set_labels',
    `issue:${issueReferenceId(args.issue)}`,
    args as unknown as Record<string, unknown>,
    deps,
    async (partial, savePartial) => {
      const cached = partial.issue as WriteIssue | undefined

      if (cached) return { issue: issueOut(cached) }
      const issue = await resolveIssue(account, args.issue, deps)

      if (!issue.team) throw fail('Linear issue has no team.')
      const teamLabels = await queryLinear<{
        team?: { labels?: { nodes?: { id: string; name: string }[] } | null } | null
      }>(account, TEAM_LABELS_QUERY, { team: issue.team.id }, deps)
      const known = new Map<string, { id: string; name: string }>()

      for (const label of [
        ...(teamLabels.team?.labels?.nodes ?? []),
        ...(issue.labels?.nodes ?? []),
      ])
        known.set(label.id, label)
      const resolveLabel = (value: string): { id: string; name: string } => {
        const direct = known.get(value)
        const byName = [...known.values()].find(
          (label) => label.name.toLowerCase() === value.trim().toLowerCase(),
        )
        const found = direct ?? byName

        if (!found) throw new AppError(404, 'linear_not_found', `Linear label not found: ${value}`)

        return found
      }
      const adds = (args.add ?? []).map(resolveLabel)
      const removes = (args.remove ?? []).map(resolveLabel)
      const applied = Array.isArray(partial.applied) ? (partial.applied as string[]) : []
      let current = issue as WriteIssue

      for (const label of adds) {
        if (applied.includes(`+${label.id}`)) continue
        const data = await queryLinear<{
          issueAddLabel?: { success?: boolean; issue?: WriteIssue | null }
        }>(account, ISSUE_ADD_LABEL_MUTATION, { id: issue.id, labelId: label.id }, deps)
        const payload = assertSuccess(data.issueAddLabel, 'Linear did not add the label.')

        if (payload.issue) current = payload.issue
        applied.push(`+${label.id}`)
        await savePartial({ applied, issue: current })
      }
      for (const label of removes) {
        if (applied.includes(`-${label.id}`)) continue
        const data = await queryLinear<{
          issueRemoveLabel?: { success?: boolean; issue?: WriteIssue | null }
        }>(account, ISSUE_REMOVE_LABEL_MUTATION, { id: issue.id, labelId: label.id }, deps)
        const payload = assertSuccess(data.issueRemoveLabel, 'Linear did not remove the label.')

        if (payload.issue) current = payload.issue
        applied.push(`-${label.id}`)
        await savePartial({ applied, issue: current })
      }

      return { issue: issueOut(current) }
    },
  )
}

type SetCycleProjectArgs = WriteArgs['setCycleProject']
export async function setCycleProjectTool(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  args: SetCycleProjectArgs,
  deps: LinearToolDeps,
): Promise<Record<string, unknown>> {
  await prepareAndCheckWrite(ctx, account, deps, 'direct')

  return withOperation(
    ctx,
    account,
    'set_cycle_project',
    `issue:${issueReferenceId(args.issue)}`,
    args as unknown as Record<string, unknown>,
    deps,
    async (partial, _savePartial) => {
      const cached = partial.issue as WriteIssue | undefined

      if (cached) return { issue: issueOut(cached) }
      const issue = await resolveIssue(account, args.issue, deps)
      const input: Record<string, unknown> = {}

      if (args.cycleId !== undefined) input.cycleId = args.cycleId
      if (args.projectId !== undefined) input.projectId = args.projectId
      const data = await queryLinear<{
        issueUpdate?: { success?: boolean; issue?: WriteIssue | null }
      }>(account, ISSUE_UPDATE_MUTATION, { id: issue.id, input }, deps)
      const payload = assertSuccess(data.issueUpdate, 'Linear did not move the issue.')

      if (!payload.issue) throw fail('Linear did not return the updated issue.')

      return { issue: issueOut(payload.issue) }
    },
  )
}

type LinkPrArgs = WriteArgs['linkPr']
export async function linkPrTool(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  args: LinkPrArgs,
  deps: LinearToolDeps,
): Promise<Record<string, unknown>> {
  await prepareAndCheckWrite(ctx, account, deps, 'direct')

  return withOperation(
    ctx,
    account,
    'link_pr',
    `issue:${issueReferenceId(args.issue)}:${args.url}`,
    args as unknown as Record<string, unknown>,
    deps,
    async (partial, savePartial) => {
      const issue = await resolveIssue(account, args.issue, deps)
      const kind = prKind(args.url)
      const existing = await findPrLink(ctx, account, issue.id, args.url)

      if (existing?.attachmentId && !partial.attachment) {
        const result = {
          attachment: { id: existing.attachmentId, url: args.url, title: args.title ?? null },
          link: { issueId: issue.id, url: args.url, provider: kind },
        }

        return result
      }
      let attachment = partial.attachment as
        { id: string; title?: string | null; url?: string | null } | undefined

      if (!attachment) {
        const gitlab = parseGitlabMergeRequest(args.url)
        const mutation =
          kind === 'github'
            ? ATTACHMENT_GITHUB_PR_MUTATION
            : kind === 'gitlab' && gitlab
              ? ATTACHMENT_GITLAB_MR_MUTATION
              : ATTACHMENT_URL_MUTATION
        const title = args.title ?? args.url
        const variables: Record<string, unknown> = { issueId: issue.id, url: args.url, title }

        if (kind === 'gitlab' && gitlab) {
          variables.number = gitlab.number
          variables.projectPathWithNamespace = gitlab.projectPathWithNamespace
        }
        const data = await queryLinear<{
          attachmentLinkGitHubPR?: AttachmentPayload
          attachmentLinkGitLabMR?: AttachmentPayload
          attachmentLinkURL?: AttachmentPayload
        }>(account, mutation, variables, deps)
        const payload = assertSuccess(
          data.attachmentLinkGitHubPR ?? data.attachmentLinkGitLabMR ?? data.attachmentLinkURL,
          'Linear did not link the pull request.',
        )

        if (!payload.attachment) throw fail('Linear did not return the attachment.')
        attachment = payload.attachment
        await savePartial({ attachment })
      }
      await savePrItemLink({
        ctx,
        account,
        issueId: issue.id,
        url: args.url,
        provider: kind,
        attachmentId: attachment.id,
        title: args.title,
        now: deps.now?.(),
      })

      return {
        attachment: {
          id: attachment.id,
          title: attachment.title ?? null,
          url: attachment.url ?? args.url,
        },
        link: { issueId: issue.id, url: args.url, provider: kind },
      }
    },
  )
}

type AttachmentPayload = {
  success?: boolean
  attachment?: { id: string; title?: string | null; url?: string | null } | null
}

type GitlabMergeRequest = { number: number; projectPathWithNamespace: string }

function parseGitlabMergeRequest(url: string): GitlabMergeRequest | null {
  if (!url.startsWith('https://')) return null
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean)
    const marker = parts.lastIndexOf('merge_requests')

    if (marker < 2 || parts[marker - 1] !== '-') return null
    const projectPathWithNamespace = parts.slice(0, marker - 1).join('/')
    const numberText = parts[marker + 1]

    if (!projectPathWithNamespace || !numberText || !/^\d+$/u.test(numberText)) return null
    const number = Number(numberText)

    if (!Number.isSafeInteger(number) || number <= 0) return null

    return { number, projectPathWithNamespace }
  } catch {
    return null
  }
}

function prKind(url: string): 'github' | 'gitlab' | 'url' {
  if (/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/iu.test(url)) return 'github'
  if (parseGitlabMergeRequest(url)) return 'gitlab'

  return 'url'
}

async function findPrLink(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  issueId: string,
  url: string,
) {
  return linearItemLinks().findOne({
    teamId: ctx.teamId,
    kind: 'pr',
    account: account.id,
    issueId,
    url,
  })
}

type RelateIssuesArgs = WriteArgs['relateIssues']
export async function relateIssuesTool(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  args: RelateIssuesArgs,
  deps: LinearToolDeps,
): Promise<Record<string, unknown>> {
  await prepareAndCheckWrite(ctx, account, deps, 'direct')

  return withOperation(
    ctx,
    account,
    'relate_issues',
    `issue:${issueReferenceId(args.issue)}:${issueReferenceId(args.relatedIssue)}:${args.relation}`,
    args as unknown as Record<string, unknown>,
    deps,
    async (partial, savePartial, run) => {
      let relation = partial.relation as WriteRelation | null | undefined
      let reused = false
      const findCurrent = () =>
        findCreatedEntity<WriteRelation>(
          account,
          ISSUE_RELATION_BY_ID_QUERY,
          'issueRelation',
          run.clientId,
          deps,
        )

      if (!relation && run.prior) {
        const prior = await findPriorCreated(
          run,
          (id) =>
            findCreatedEntity<WriteRelation>(
              account,
              ISSUE_RELATION_BY_ID_QUERY,
              'issueRelation',
              id,
              deps,
            ),
          { requireSameArgs: true },
        )

        relation = prior.item ?? undefined
        reused = prior.reused
      }
      if (!relation && run.resumed) {
        relation = (await findCurrent()) ?? undefined
      }
      if (relation) await savePartial({ relation })
      if (!relation) {
        const issue = await resolveIssue(account, args.issue, deps)
        const related = await resolveIssue(account, args.relatedIssue, deps)
        const input =
          args.relation === 'blocked_by'
            ? {
                id: run.clientId,
                issueId: related.id,
                relatedIssueId: issue.id,
                type: 'blocks',
              }
            : {
                id: run.clientId,
                issueId: issue.id,
                relatedIssueId: related.id,
                type: args.relation,
              }

        relation = await createOrFindCreated(async () => {
          const data = await queryLinear<{
            issueRelationCreate?: {
              success?: boolean
              issueRelation?: WriteRelation | null
            }
          }>(account, ISSUE_RELATION_CREATE_MUTATION, { input }, deps)
          const payload = assertSuccess(
            data.issueRelationCreate,
            'Linear did not relate the issues.',
          )

          if (!payload.issueRelation) throw fail('Linear did not return the relation.')

          return payload.issueRelation
        }, findCurrent)
        await savePartial({ relation })
      }

      return { relation, ...(reused ? previousCreated : {}) }
    },
  )
}

type LinkConversationArgs = WriteArgs['linkConversation']
export async function linkConversationTool(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  args: LinkConversationArgs,
  deps: LinearToolDeps,
): Promise<Record<string, unknown>> {
  await prepareAndCheckWrite(ctx, account, deps, 'direct')

  return withOperation(
    ctx,
    account,
    'link_conversation',
    `issue:${issueReferenceId(args.issue)}:session:${ctx.sessionId}`,
    args as unknown as Record<string, unknown>,
    deps,
    async (partial, savePartial) => {
      const issue = await resolveIssue(account, args.issue, deps)
      const orgId = account.organizationId
      const conversation = await getConversationBySessionId(ctx.sessionId)

      if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
      if (!orgId) throw fail('Linear organization was not identified.')
      const url = internalConversationUrl(ctx.teamId, ctx.sessionId)
      const existing = await findConversationItemLink({
        teamId: ctx.teamId,
        sessionId: ctx.sessionId,
        orgId,
        issueId: issue.id,
      })

      if (
        existing &&
        !existing.account.startsWith('workspace:') &&
        account.source === 'workspace' &&
        !args.accountId
      )
        throw new AppError(
          403,
          'linear_not_allowed',
          `This issue is linked with the person's own Linear account. Only if they agree to the team's account reading it from now on, call again with accountId: ${account.id}`,
        )
      let attachment = partial.attachment as
        { id: string; title?: string | null; url?: string | null } | undefined

      if (!attachment && existing?.attachmentId)
        attachment = { id: existing.attachmentId, title: 'Mexerica session', url }
      if (!attachment) {
        const data = await queryLinear<{ attachmentLinkURL?: AttachmentPayload }>(
          account,
          ATTACHMENT_URL_MUTATION,
          { issueId: issue.id, url, title: 'Mexerica session' },
          deps,
        )
        const payload = assertSuccess(
          data.attachmentLinkURL,
          'Linear did not link the conversation.',
        )

        if (!payload.attachment) throw fail('Linear did not return the attachment.')
        attachment = payload.attachment
        await savePartial({ attachment })
      }
      await linkConversationResource(conversation, account, issue)
      await saveConversationItemLink({
        ctx,
        account,
        issueId: issue.id,
        issueIdentifier: issue.identifier,
        attachmentId: attachment.id,
        now: deps.now?.(),
      })

      return {
        issue: {
          id: issue.id,
          identifier: issue.identifier,
          title: issue.title,
          url: issue.url,
        },
        attachment: {
          id: attachment.id,
          title: attachment.title ?? 'Mexerica session',
          url: attachment.url ?? url,
        },
        conversation: { id: ctx.sessionId, url },
      }
    },
  )
}
