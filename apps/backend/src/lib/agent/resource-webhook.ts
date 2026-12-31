// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { pullStateSet } from '@/mexerica/linked-resource-state'
import { z } from 'zod'

import { getGithubAppSlug } from '@/lib/byos/github-app-auth'
import {
  authorizeGithubResourceWake,
  enqueueGuardedResourceTurn,
  resolvePushActor,
  revalidateResourceTurnActor,
} from '@/mexerica/bot-dispatch/resource-guard'
import { watchedCi } from '@/mexerica/pr-watch/apply'
import { wakePullTasks } from '@/mexerica/project-issues/sync-wake-pulls'
import { settleLinkedTasks } from '@/mexerica/task-completion/merge'
import { forgetMergeProofs } from '@/mexerica/task-completion/merge-proof'
import { getConversationBySessionId } from './db'
import { commitPullKeys } from './github-commit-pulls'
import { bindOpenedPull, canPush, pullHead } from './github-pull-autobind'
import { mergedAtOf } from './merged-at'
import { updateLinkedPull } from './resource-updates'
import {
  githubHealthTargets,
  githubUnattachedSuiteCommit,
  refreshLinkedPullHealth,
} from './resource-webhook-health'
import {
  linkedConversations,
  allowedResourceRecipients,
  resourceCredentialAllowed,
} from './session-resource-lookup'
import { enqueueResourceTurn } from './thread-queue'

import type { ResourceTurnMeta, ResourceWakeOptions } from '@/mexerica/bot-dispatch/resource-guard'

const pr = z.object({ number: z.number().int().positive() })
const payloadSchema = z.object({
  installation: z.object({ id: z.number().int().positive() }),
  repository: z.object({
    id: z.number().int().positive(),
    full_name: z
      .string()
      .regex(/^[\w.-]+\/[\w.-]+$/)
      .optional(),
  }),
  action: z.string().max(100).optional(),
  reason: z.string().max(100).optional(),
  sender: z.object({ type: z.string(), login: z.string() }).optional(),
  pull_request: pr
    .extend({
      state: z.string().optional(),
      merged: z.boolean().optional(),
      draft: z.boolean().optional(),
      merged_at: z.string().nullable().optional(),
      head: pullHead.optional(),
    })
    .optional(),
  issue: pr.extend({ state: z.string().optional() }).optional(),
  check_suite: z
    .object({ pull_requests: z.array(pr), status: z.string(), conclusion: z.string().nullable() })
    .optional(),
  sha: z
    .string()
    .regex(/^[0-9a-f]{40}$/)
    .optional(),
  state: z.string().optional(),
  context: z.string().max(255).optional(),
})

type Payload = z.infer<typeof payloadSchema>

function ownEvent(body: Payload) {
  const appSlug = getGithubAppSlug()

  return appSlug !== undefined && body.sender?.login === `${appSlug}[bot]`
}

/**
 * Only route PR and issue events; ignore edits and intermediate CI churn.
 * `commitPulls` are the PRs a status or a fork's check suite names only by commit.
 */
export function githubResourceEvents(event: string, payload: unknown, commitPulls: string[] = []) {
  const parsed = payloadSchema.safeParse(payload)

  if (!parsed.success) return []
  const body = parsed.data
  const action = body.action ?? ''
  const commitNumbers = commitPulls.map((key) => Number(key.split('/').pop()))
  let numbers: number[] = []
  let actor: { login: string; repository: string } | undefined
  const summary = `GitHub ${event}.${action}${body.reason ? ' (' + body.reason + ')' : ''}.`
  let ci = false

  if (
    event === 'check_suite' &&
    action === 'completed' &&
    body.check_suite?.status === 'completed'
  ) {
    // CI results are reported against our own pushes, so only they skip the self-event filter.
    numbers = [...body.check_suite.pull_requests.map((pull) => pull.number), ...commitNumbers]
    ci = true
  } else if (ownEvent(body)) {
    return []
  } else if (event === 'status') {
    numbers = commitNumbers
    ci = true
  } else if (
    event === 'pull_request' &&
    ['opened', 'reopened', 'closed', 'synchronize', 'ready_for_review'].includes(action)
  ) {
    if (body.pull_request) numbers = [body.pull_request.number]
  } else if (event === 'pull_request' && action === 'dequeued' && body.reason !== 'MANUAL') {
    if (body.pull_request?.state === 'open') numbers = [body.pull_request.number]
  } else if (event === 'pull_request_review' && ['submitted', 'dismissed'].includes(action)) {
    if (body.pull_request && body.sender?.type === 'Bot') {
      // Review Apps (council bots, Copilot) have no repository permission to check.
      numbers = [body.pull_request.number]
    } else if (body.pull_request && body.sender && body.repository.full_name) {
      numbers = [body.pull_request.number]
      actor = { login: body.sender.login, repository: body.repository.full_name }
    }
  } else if (event === 'issues' && ['assigned', 'closed', 'reopened'].includes(action)) {
    if (body.issue) numbers = [body.issue.number]
  } else if (event === 'issue_comment' && action === 'created' && body.issue) {
    // A comment on a pull request or on an issue: only a linked one has a session to wake.
    // Bot comments stay out so bots replying to each other cannot loop a session.
    if (body.sender && body.sender.type !== 'Bot' && body.repository.full_name) {
      numbers = [body.issue.number]
      actor = { login: body.sender.login, repository: body.repository.full_name }
    }
  }

  return [...new Set(numbers)].map((number) => ({
    key: `github/${body.installation.id}/${body.repository.id}/${number}`,
    installationId: body.installation.id,
    actor,
    summary,
    ci,
  }))
}

/** A finished commit status, including our own events for tag health. */
export function githubStatusCommit(event: string, payload: unknown) {
  if (event !== 'status') return null
  const parsed = payloadSchema.safeParse(payload)

  if (!parsed.success) return null
  const body = parsed.data

  if (!body.sha || !body.repository.full_name) return null
  if (!['success', 'failure', 'error'].includes(body.state ?? '')) return null

  return {
    installationId: body.installation.id,
    repositoryId: body.repository.id,
    repository: body.repository.full_name,
    sha: body.sha,
  }
}

const PULL_STATE_ACTIONS = new Set(['closed', 'reopened', 'converted_to_draft', 'ready_for_review'])

/**
 * The state a linked PR or issue tag should show after an open, close or draft change.
 * Unlike wakeups this includes our own events: agents merge through the App,
 * and a tag that only refreshed on a wake would stay "open" after every such
 * merge.
 */
export function githubPullState(event: string, payload: unknown) {
  const parsed = payloadSchema.safeParse(payload)

  if (!['pull_request', 'issues'].includes(event) || !parsed.success) return null
  const { action, installation, repository, pull_request, issue } = parsed.data
  const pull: Payload['pull_request'] = event === 'issues' ? issue : pull_request

  if (!pull?.state || !PULL_STATE_ACTIONS.has(action ?? '')) return null

  return {
    key: `github/${String(installation.id)}/${String(repository.id)}/${String(pull.number)}`,
    state: pull.merged ? 'merged' : pull.state,
    draft: Boolean(pull.draft),
    ...(pull.merged && mergedAtOf(pull.merged_at) ? { mergedAt: mergedAtOf(pull.merged_at) } : {}),
  }
}

/** Links an opened PR to the session named on its commits, if the sender can be trusted to name one. */
async function autoBindOpenedPull(event: string, payload: unknown) {
  const parsed = payloadSchema.safeParse(payload)

  if (event !== 'pull_request' || !parsed.success || parsed.data.action !== 'opened') return
  const { installation, repository, pull_request: pull, sender } = parsed.data

  if (!pull?.head || !sender || !repository.full_name) return
  await bindOpenedPull(
    installation.id,
    repository.full_name,
    { ...pull, head: pull.head },
    async () =>
      ownEvent(parsed.data)
        ? true
        : await canPush(installation.id, repository.full_name!, sender.login),
  )
}

export type ResourceTurn = ResourceTurnMeta & {
  sessionId: string
  resourceId: string
  messageId: string
  summary: string
  mergedAt?: string
}

async function refreshHealth(event: string, payload: unknown) {
  const commit = githubStatusCommit(event, payload) ?? githubUnattachedSuiteCommit(event, payload)
  const commitPulls = commit ? await commitPullKeys(commit) : []
  const settled = await refreshLinkedPullHealth(
    commit ? commitPulls.map((key) => ({ ...commit, key })) : githubHealthTargets(event, payload),
  )

  return { commitPulls, settled }
}

export async function routeResourceWebhook(
  event: string,
  payload: unknown,
  deliveryId: string,
  options?: ResourceWakeOptions,
) {
  forgetMergeProofs(event, payload)
  await wakeLinkedSessions(event, payload, deliveryId, options)
  await autoBindOpenedPull(event, payload)
  await settleLinkedTasks(githubPullState(event, payload), deliveryId, options)
  await wakePullTasks([...githubResourceEvents(event, payload), githubPullState(event, payload)])
}

async function wakeLinkedSessions(
  event: string,
  payload: unknown,
  deliveryId: string,
  options?: ResourceWakeOptions,
) {
  const pullState = githubPullState(event, payload)

  if (pullState) {
    const ids = await allowedResourceRecipients(pullState.key)

    await updateLinkedPull(ids, pullState.key, pullStateSet(pullState))
  }
  const { commitPulls, settled } = await refreshHealth(event, payload)
  const events = githubResourceEvents(event, payload, commitPulls)

  if (!events.length) return
  if (!deliveryId || deliveryId.length > 200)
    throw new Error('A bounded GitHub delivery ID is required')
  let actorAllowed: Promise<boolean> | undefined

  for (const routed of events) {
    const ci = routed.ci ? settled.get(routed.key) : undefined

    if (routed.ci && !ci) continue
    const wakeCtx = { event, deliveryId, payload, options, ...routed }

    for await (const conversation of linkedConversations(routed.key)) {
      const resource = conversation.linkedResources?.find((entry) => entry.key === routed.key)
      const decision =
        resource && (await authorizeGithubResourceWake(conversation, resource, wakeCtx))

      if (!resource || !decision?.allow) continue
      if (resource.state !== 'open' && pullState?.key !== routed.key) continue
      if (!(await resourceCredentialAllowed(conversation, resource))) continue
      const pushActor = resolvePushActor(routed.actor, decision)

      if (pushActor) {
        actorAllowed ??= canPush(routed.installationId, pushActor.repository, pushActor.login)
        if (!(await actorAllowed)) continue
      }
      const wakeCi = ci ? await watchedCi(conversation, resource, ci) : undefined

      if (wakeCi === null) continue
      const meta = {
        deliveryId,
        ci: wakeCi,
        summary: routed.summary,
        decision,
        mergedAt: pullState?.mergedAt,
      }

      await enqueueGuardedResourceTurn(conversation, resource, meta, enqueueResourceTurn)
    }
  }
}

export async function authorizedResourceTurn(data: ResourceTurn) {
  const conversation = await getConversationBySessionId(data.sessionId)
  const resource = conversation?.linkedResources?.find((entry) => entry.id === data.resourceId)
  const allowed =
    conversation &&
    resource &&
    (await resourceCredentialAllowed(conversation, resource)) &&
    (await revalidateResourceTurnActor(conversation, resource, data))

  return allowed ? { conversation, resource } : null
}
